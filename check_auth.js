// Add this to your existing app.js, at the very beginning
document.addEventListener('DOMContentLoaded', function() {
    // Check authentication status
    checkAuthStatus();
    
    // Add logout functionality if logout button exists
    const logoutBtn = document.getElementById('logoutBtn');
    if (logoutBtn) {
        logoutBtn.addEventListener('click', function(e) {
            e.preventDefault();
            logout();
        });
    }
});

async function checkAuthStatus() {
    try {
        const response = await fetch('auth.php?action=check');
        const data = await response.json();
        
        if (!data.authenticated && !window.location.href.includes('login.html')) {
            window.location.href = 'login.html';
        }
    } catch (error) {
        console.error('Auth check failed:', error);
        if (!window.location.href.includes('login.html')) {
            window.location.href = 'login.html';
        }
    }
}

async function logout() {
    try {
        const response = await fetch('auth.php?action=logout');
        const data = await response.json();
        if (data.success) {
            try { sessionStorage.removeItem('auth_username'); } catch (_) {}
            window.location.href = 'login.html';
        }
    } catch (error) {
        console.error('Logout failed:', error);
    }
}