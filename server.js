const express = require("express");
const cors = require("cors");
const path = require("path");
const pool = require("./db");

const app = express();

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "../frontend")));

const CURRENT_USER = 1;

// Initialize database
async function initializeDatabase() {
    await pool.query(`
        CREATE TABLE IF NOT EXISTS users (
            id SERIAL PRIMARY KEY,
            username VARCHAR(50) UNIQUE NOT NULL,
            full_name VARCHAR(100) NOT NULL,
            bio TEXT DEFAULT '',
            avatar TEXT DEFAULT '',
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS posts (
            id SERIAL PRIMARY KEY,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            caption TEXT,
            image_url TEXT,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS comments (
            id SERIAL PRIMARY KEY,
            post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            content TEXT NOT NULL,
            created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS likes (
            id SERIAL PRIMARY KEY,
            post_id INTEGER REFERENCES posts(id) ON DELETE CASCADE,
            user_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(post_id, user_id)
        );

        CREATE TABLE IF NOT EXISTS followers (
            id SERIAL PRIMARY KEY,
            follower_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            following_id INTEGER REFERENCES users(id) ON DELETE CASCADE,
            UNIQUE(follower_id, following_id),
            CHECK(follower_id <> following_id)
        );
    `);

    await pool.query(`
        INSERT INTO users (username, full_name, bio, avatar)
        VALUES
        ('farhan', 'Farhan Shaikh', 'Developer | Technology enthusiast', 'https://i.pravatar.cc/150?img=12'),
        ('alex', 'Alex Morgan', 'Photographer and traveler', 'https://i.pravatar.cc/150?img=11'),
        ('sarah', 'Sarah Johnson', 'Designer | Creative mind', 'https://i.pravatar.cc/150?img=47'),
        ('daniel', 'Daniel Smith', 'Fitness and lifestyle', 'https://i.pravatar.cc/150?img=13')
        ON CONFLICT (username) DO NOTHING;
    `);

    const result = await pool.query("SELECT COUNT(*) FROM posts");

    if (Number(result.rows[0].count) === 0) {
        await pool.query(`
            INSERT INTO posts (user_id, caption, image_url)
            VALUES
            (2, 'Exploring beautiful places and creating memories. 🌍',
             'https://images.unsplash.com/photo-1470770841072-f978cf4d019e?w=900'),
            (3, 'Creativity is intelligence having fun. ✨',
             'https://images.unsplash.com/photo-1497366754035-f200968a6e72?w=900'),
            (4, 'Stay consistent. Your future self will thank you. 💪',
             'https://images.unsplash.com/photo-1534438327276-14e5300c3a48?w=900');
        `);
    }

    console.log("Database tables initialized.");
}

// Get current user
app.get("/api/me", async (req, res) => {
    try {
        const result = await pool.query(
            "SELECT * FROM users WHERE id = $1",
            [CURRENT_USER]
        );
        res.json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get all users
app.get("/api/users", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT u.id, u.username, u.full_name, u.bio, u.avatar,
            (SELECT COUNT(*) FROM followers WHERE following_id = u.id) AS followers,
            (SELECT COUNT(*) FROM followers WHERE follower_id = u.id) AS following,
            EXISTS(
                SELECT 1 FROM followers
                WHERE follower_id = $1 AND following_id = u.id
            ) AS is_following
            FROM users u
            WHERE u.id <> $1
            ORDER BY u.id
        `, [CURRENT_USER]);

        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get feed
app.get("/api/posts", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT p.id, p.caption, p.image_url, p.created_at,
                   u.id AS user_id, u.username, u.full_name, u.avatar,
                   COUNT(DISTINCT l.id) AS likes,
                   COUNT(DISTINCT c.id) AS comments,
                   EXISTS(
                       SELECT 1 FROM likes
                       WHERE post_id = p.id AND user_id = $1
                   ) AS liked
            FROM posts p
            JOIN users u ON p.user_id = u.id
            LEFT JOIN likes l ON p.id = l.post_id
            LEFT JOIN comments c ON p.id = c.post_id
            GROUP BY p.id, u.id
            ORDER BY p.created_at DESC
        `, [CURRENT_USER]);

        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Create post
app.post("/api/posts", async (req, res) => {
    try {
        const { caption, image_url } = req.body;

        if (!caption || !caption.trim()) {
            return res.status(400).json({ error: "Caption is required." });
        }

        const result = await pool.query(`
            INSERT INTO posts (user_id, caption, image_url)
            VALUES ($1, $2, $3)
            RETURNING *
        `, [CURRENT_USER, caption.trim(), image_url || null]);

        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Like or unlike post
app.post("/api/posts/:id/like", async (req, res) => {
    try {
        const postId = Number(req.params.id);

        const existing = await pool.query(
            "SELECT id FROM likes WHERE post_id = $1 AND user_id = $2",
            [postId, CURRENT_USER]
        );

        let liked;

        if (existing.rows.length > 0) {
            await pool.query(
                "DELETE FROM likes WHERE post_id = $1 AND user_id = $2",
                [postId, CURRENT_USER]
            );
            liked = false;
        } else {
            await pool.query(
                "INSERT INTO likes (post_id, user_id) VALUES ($1, $2)",
                [postId, CURRENT_USER]
            );
            liked = true;
        }

        const count = await pool.query(
            "SELECT COUNT(*) FROM likes WHERE post_id = $1",
            [postId]
        );

        res.json({ liked, likes: Number(count.rows[0].count) });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get comments
app.get("/api/posts/:id/comments", async (req, res) => {
    try {
        const result = await pool.query(`
            SELECT c.id, c.content, c.created_at,
                   u.username, u.full_name, u.avatar
            FROM comments c
            JOIN users u ON c.user_id = u.id
            WHERE c.post_id = $1
            ORDER BY c.created_at ASC
        `, [Number(req.params.id)]);

        res.json(result.rows);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Add comment
app.post("/api/posts/:id/comments", async (req, res) => {
    try {
        const { content } = req.body;

        if (!content || !content.trim()) {
            return res.status(400).json({ error: "Comment cannot be empty." });
        }

        const result = await pool.query(`
            INSERT INTO comments (post_id, user_id, content)
            VALUES ($1, $2, $3)
            RETURNING *
        `, [Number(req.params.id), CURRENT_USER, content.trim()]);

        res.status(201).json(result.rows[0]);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Follow or unfollow user
app.post("/api/users/:id/follow", async (req, res) => {
    try {
        const userId = Number(req.params.id);

        if (!Number.isInteger(userId) || userId === CURRENT_USER) {
            return res.status(400).json({ error: "Invalid user." });
        }

        const existing = await pool.query(`
            SELECT id FROM followers
            WHERE follower_id = $1 AND following_id = $2
        `, [CURRENT_USER, userId]);

        let following;

        if (existing.rows.length) {
            await pool.query(`
                DELETE FROM followers
                WHERE follower_id = $1 AND following_id = $2
            `, [CURRENT_USER, userId]);
            following = false;
        } else {
            await pool.query(`
                INSERT INTO followers (follower_id, following_id)
                VALUES ($1, $2)
            `, [CURRENT_USER, userId]);
            following = true;
        }

        res.json({ following });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Get profile and profile posts
app.get("/api/users/:id", async (req, res) => {
    try {
        const id = Number(req.params.id);

        const user = await pool.query(`
            SELECT u.id, u.username, u.full_name, u.bio, u.avatar,
                (SELECT COUNT(*) FROM posts WHERE user_id = u.id) AS posts,
                (SELECT COUNT(*) FROM followers WHERE following_id = u.id) AS followers,
                (SELECT COUNT(*) FROM followers WHERE follower_id = u.id) AS following,
                EXISTS(
                    SELECT 1 FROM followers
                    WHERE follower_id = $2 AND following_id = u.id
                ) AS is_following
            FROM users u WHERE u.id = $1
        `, [id, CURRENT_USER]);

        if (!user.rows.length) {
            return res.status(404).json({ error: "User not found." });
        }

        const posts = await pool.query(
            "SELECT * FROM posts WHERE user_id = $1 ORDER BY created_at DESC",
            [id]
        );

        res.json({ user: user.rows[0], posts: posts.rows });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// Start server
async function startServer() {
    try {
        await initializeDatabase();

        const PORT = process.env.PORT || 3000;

        app.listen(PORT, () => {
            console.log(`CONNECT is running at http://localhost:${PORT}`);
        });
    } catch (err) {
        console.error("Server startup failed:", err.message);
        process.exit(1);
    }
}

startServer();