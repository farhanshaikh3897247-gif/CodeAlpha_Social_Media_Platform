const API = "/api";

let currentUser = null;
let allUsers = [];
let allPosts = [];

const $ = (id) => document.getElementById(id);

// Show notifications
function showToast(message) {
    const toast = $("toast");
    toast.textContent = message;
    toast.classList.add("show");

    setTimeout(() => {
        toast.classList.remove("show");
    }, 2500);
}

// API helper
async function request(url, options = {}) {
    const response = await fetch(API + url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...options.headers
        }
    });

    const data = await response.json();

    if (!response.ok) {
        throw new Error(data.error || "Something went wrong.");
    }

    return data;
}

// Escape user content before inserting into HTML
function escapeHTML(value = "") {
    return String(value).replace(/[&<>"']/g, char => ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;"
    })[char]);
}

// Validate image URLs
function safeImage(url, fallback = "https://i.pravatar.cc/150?img=12") {
    try {
        const parsed = new URL(url);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
            return escapeHTML(parsed.href);
        }
    } catch (error) {}

    return fallback;
}

// Time formatting
function timeAgo(date) {
    const seconds = Math.floor(
        (Date.now() - new Date(date).getTime()) / 1000
    );

    if (!Number.isFinite(seconds) || seconds < 0) return "Just now";
    if (seconds < 60) return "Just now";
    if (seconds < 3600) return Math.floor(seconds / 60) + "m ago";
    if (seconds < 86400) return Math.floor(seconds / 3600) + "h ago";
    if (seconds < 604800) return Math.floor(seconds / 86400) + "d ago";

    return new Date(date).toLocaleDateString();
}

// Load current user
async function loadCurrentUser() {
    currentUser = await request("/me");

    $("sidebarAvatar").src = safeImage(currentUser.avatar);
    $("createAvatar").src = safeImage(currentUser.avatar);

    $("sidebarName").textContent = currentUser.full_name;
    $("sidebarUsername").textContent = "@" + currentUser.username;
}

// Load users
async function loadUsers() {
    allUsers = await request("/users");

    renderSuggestions();
    renderStories();
    renderExplore();
}

// Stories
function renderStories() {
    const people = [
        currentUser,
        ...allUsers
    ];

    $("stories").innerHTML = people.map(user => `
        <div class="story" data-profile="${user.id}">
            <img src="${safeImage(user.avatar)}" alt="${escapeHTML(user.full_name)}">
            <p>${escapeHTML(user.username)}</p>
        </div>
    `).join("");
}

// Suggestions
function renderSuggestions() {
    $("suggestions").innerHTML = allUsers.map(user => `
        <div class="suggestion">
            <img src="${safeImage(user.avatar)}" alt="">
            <div class="suggestion-info">
                <strong>${escapeHTML(user.full_name)}</strong>
                <small>@${escapeHTML(user.username)}</small>
            </div>
            <button class="follow-btn ${user.is_following ? "following" : ""}"
                data-follow="${user.id}">
                ${user.is_following ? "Following" : "Follow"}
            </button>
        </div>
    `).join("");
}

// Load feed
async function loadPosts() {
    allPosts = await request("/posts");
    renderPosts();
}

// Render posts
function renderPosts() {
    if (!allPosts.length) {
        $("feed").innerHTML = `
            <div class="empty-state">
                No posts yet. Be the first to share something!
            </div>
        `;
        return;
    }

    $("feed").innerHTML = allPosts.map(post => `
        <article class="post-card" data-post="${post.id}">

            <div class="post-user">
                <img src="${safeImage(post.avatar)}" alt="">
                <div>
                    <strong>${escapeHTML(post.full_name)}</strong>
                    <small>@${escapeHTML(post.username)} · ${timeAgo(post.created_at)}</small>
                </div>
            </div>

            ${post.caption ? `
                <div class="post-caption">
                    ${escapeHTML(post.caption)}
                </div>
            ` : ""}

            ${post.image_url ? `
                <img class="post-image"
                     src="${safeImage(post.image_url, "")}"
                     alt="Post image"
                     loading="lazy"
                     onerror="this.style.display='none'">
            ` : ""}

            <div class="post-actions">
                <button class="action-btn ${post.liked ? "liked" : ""}"
                    data-like="${post.id}">
                    ${post.liked ? "♥" : "♡"} ${post.likes} Likes
                </button>

                <button class="action-btn" data-comments="${post.id}">
                    ◯ ${post.comments} Comments
                </button>
            </div>

            <div class="comments" id="comments-${post.id}"></div>

            <form class="comment-form" data-comment-form="${post.id}">
                <input type="text"
                    name="content"
                    placeholder="Write a comment..."
                    maxlength="1000"
                    required>
                <button type="submit">Post</button>
            </form>

        </article>
    `).join("");
}

// Publish post
async function publishPost() {
    const caption = $("postCaption").value.trim();
    const image = $("postImage").value.trim();

    if (!caption) {
        showToast("Please write a caption first.");
        return;
    }

    try {
        if (image) {
            const parsed = new URL(image);
            if (!["http:", "https:"].includes(parsed.protocol)) {
                throw new Error("Invalid image URL.");
            }
        }

        await request("/posts", {
            method: "POST",
            body: JSON.stringify({
                caption,
                image_url: image || null
            })
        });

        $("postCaption").value = "";
        $("postImage").value = "";

        await loadPosts();
        showToast("Your post was published!");
    } catch (error) {
        showToast(error.message);
    }
}

// Like and unlike
async function toggleLike(postId) {
    try {
        await request(`/posts/${postId}/like`, {
            method: "POST"
        });

        await loadPosts();
    } catch (error) {
        showToast(error.message);
    }
}

// Load comments
async function loadComments(postId) {
    const comments = await request(`/posts/${postId}/comments`);

    const container = $(`comments-${postId}`);

    if (!container) return;

    container.innerHTML = comments.map(comment => `
        <div class="comment-item">
            <strong>${escapeHTML(comment.username)}</strong>
            ${escapeHTML(comment.content)}
        </div>
    `).join("");
}

// Add comment
async function addComment(postId, content) {
    try {
        await request(`/posts/${postId}/comments`, {
            method: "POST",
            body: JSON.stringify({ content })
        });

        await loadComments(postId);
        await loadPosts();

        showToast("Comment added!");
    } catch (error) {
        showToast(error.message);
    }
}

// Follow and unfollow
async function toggleFollow(userId) {
    try {
        await request(`/users/${userId}/follow`, {
            method: "POST"
        });

        await loadUsers();
        showToast("Follow status updated!");
    } catch (error) {
        showToast(error.message);
    }
}

// Explore users
function renderExplore(search = "") {
    const filtered = allUsers.filter(user =>
        user.full_name.toLowerCase().includes(search.toLowerCase()) ||
        user.username.toLowerCase().includes(search.toLowerCase())
    );

    $("exploreUsers").innerHTML = filtered.length
        ? filtered.map(user => `
            <div class="explore-user">
                <div class="explore-user-info">
                    <img src="${safeImage(user.avatar)}" alt="">
                    <div>
                        <strong>${escapeHTML(user.full_name)}</strong>
                        <small>@${escapeHTML(user.username)}</small>
                    </div>
                </div>

                <button class="follow-btn ${user.is_following ? "following" : ""}"
                    data-follow="${user.id}">
                    ${user.is_following ? "Following" : "Follow"}
                </button>
            </div>
        `).join("")
        : `<div class="empty-state">No users found.</div>`;
}

// Profile
async function showProfile(userId) {
    try {
        const data = await request(`/users/${userId}`);
        const user = data.user;

        $("profileContent").innerHTML = `
            <div class="profile-card">

                <div class="profile-header">
                    <img src="${safeImage(user.avatar)}" alt="Profile picture">

                    <div class="profile-details">
                        <h2>${escapeHTML(user.full_name)}</h2>
                        <p>@${escapeHTML(user.username)}</p>
                        <p>${escapeHTML(user.bio)}</p>

                        <div class="profile-stats">
                            <div>
                                <strong>${user.posts}</strong>
                                <span>Posts</span>
                            </div>

                            <div>
                                <strong>${user.followers}</strong>
                                <span>Followers</span>
                            </div>

                            <div>
                                <strong>${user.following}</strong>
                                <span>Following</span>
                            </div>
                        </div>

                        ${Number(user.id) !== Number(currentUser.id) ? `
                            <button class="primary-btn profile-follow"
                                data-follow="${user.id}">
                                ${user.is_following ? "Following" : "Follow"}
                            </button>
                        ` : ""}
                    </div>
                </div>

            </div>

            <div class="feed-heading">
                <h2>Posts</h2>
                <span>${data.posts.length} posts</span>
            </div>

            <div class="profile-posts">
                ${data.posts.map(post => `
                    ${post.image_url ? `
                        <img src="${safeImage(post.image_url, "")}"
                             alt="User post"
                             onerror="this.style.display='none'">
                    ` : `
                        <div class="empty-state">
                            ${escapeHTML(post.caption)}
                        </div>
                    `}
                `).join("")}
            </div>
        `;

    } catch (error) {
        showToast(error.message);
    }
}

// Navigation
function changeView(view) {
    document.querySelectorAll(".view").forEach(section => {
        section.classList.add("hidden");
    });

    document.querySelectorAll(".nav-link").forEach(button => {
        button.classList.toggle(
            "active",
            button.dataset.view === view
        );
    });

    if (view === "home") {
        $("homeView").classList.remove("hidden");
        $("pageTitle").textContent = "Home Feed";
    }

    if (view === "explore") {
        $("exploreView").classList.remove("hidden");
        $("pageTitle").textContent = "Explore";
        renderExplore();
    }

    if (view === "profile") {
        $("profileView").classList.remove("hidden");
        $("pageTitle").textContent = "My Profile";
        showProfile(currentUser.id);
    }
}

// Event listeners
document.addEventListener("click", async (event) => {

    const nav = event.target.closest("[data-view]");

    if (nav) {
        changeView(nav.dataset.view);
        return;
    }

    const like = event.target.closest("[data-like]");

    if (like) {
        await toggleLike(like.dataset.like);
        return;
    }

    const follow = event.target.closest("[data-follow]");

    if (follow) {
        await toggleFollow(follow.dataset.follow);
        return;
    }

    const comments = event.target.closest("[data-comments]");

    if (comments) {
        await loadComments(comments.dataset.comments);
        return;
    }

    const story = event.target.closest("[data-profile]");

    if (story) {
        const userId = Number(story.dataset.profile);
        $("profileView").classList.remove("hidden");
        $("homeView").classList.add("hidden");
        $("exploreView").classList.add("hidden");
        $("pageTitle").textContent = "Profile";
        showProfile(userId);
    }
});

// Comment form
document.addEventListener("submit", async (event) => {
    const form = event.target.closest("[data-comment-form]");

    if (!form) return;

    event.preventDefault();

    const postId = form.dataset.commentForm;
    const content = new FormData(form).get("content").trim();

    if (!content) return;

    await addComment(postId, content);
    form.reset();
});

// Publish button
$("publishBtn").addEventListener("click", publishPost);

// Search
$("searchUsers").addEventListener("input", event => {
    renderExplore(event.target.value);
});

// Initialize application
async function initializeApp() {
    try {
        await loadCurrentUser();
        await loadUsers();
        await loadPosts();

        console.log("CONNECT application loaded successfully!");
    } catch (error) {
        console.error(error);

        $("feed").innerHTML = `
            <div class="empty-state">
                Unable to connect to the server.
                Check your PostgreSQL connection and restart the backend.
                <br><br>
                ${escapeHTML(error.message)}
            </div>
        `;
    }
}

initializeApp();