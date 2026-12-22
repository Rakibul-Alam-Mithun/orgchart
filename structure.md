
> **IMPORTANT — Data & CSV/Excel Column Sequence Rule:**
> The exact sequence of columns in `database.csv` (and any Excel/CSV data files used by this project) is referenced across multiple parts of the application (`app.js`, `save_data.php`, `data.js`, `dashboard.js`, `profile.js`, etc.).
> **Any future update or upgrade MUST NOT reorder, shift, or insert into the existing column sequence.**
> If any new data field/column needs to be added, it **must be appended at the very right (end)** as a new column so existing columns are never shifted and linked data is never corrupted.

### Bugfix (2026-09-03): Clearing District and House in profile overlay
- **Problem**: When editing a profile, clearing `District` or `House` and clicking Save caused the previous values to be restored and shown instead of saving the cleared values.
- **Cause**: In `app.js` save handler, `key === 'Dist' || key === 'House'` checked `BANGLADESH_DISTRICTS.find(...)` against `newValue`. For empty/cleared strings, the lookup returned undefined, falling into the `else` block which reverted `newValue` and the UI input back to the previous saved value (`prev`).
- **Fix**: Updated `app.js` to check `if (!newValue)` first and preserve empty strings (`newValue = ''`), allowing users to clear the fields while still restricting non-empty entries to valid Bangladesh districts.

### Auto-close stale sessions (2025-11-04)
- Backend (`auth.php`):
  - Opportunistically closes stale sessions by setting `end_time = last_seen` when `now - last_seen > 7 minutes`.
  - This sweep runs on:
    - `action=check` (auth check)
    - `action=session_start` (before resuming/starting)
    - Every request if a PHP session exists
  - No background cron required; closure happens the next time the server is hit by that user.

### Session administration actions (2025-10-31)
- Backend (`auth.php`):
  - `POST action=end_session_by_id` — sets `end_time` on a session by ID (owner or admin).
  - `POST action=delete_session` — permanently deletes a session by ID (owner or admin).
- Frontend (`setting.html`):
  - In Session Details view, `End Session` button hits `end_session_by_id` and refreshes the view/list; `Delete Session` removes the session (after confirmation) and returns to list.
### Feature (2025-10-20): Rank badge in Profile overlay
- Frontend (`index2.html`): Inserted `<img id="ovRankBadge" class="rank-badge" />` before `#ovRank` inside `.profile-rank-appt`. Hidden by default.
- Styles (`style.css`): Added `.rank-badge` with subtle glow, border, and responsive heights (32px desktop, 28px tablet, 26px mobile). Hidden by default; only shown when a valid match is found.
- Logic (`app.js`): Added `getRankBadgeSrc(rawRank)` to resolve an image under `images/Ranks/` from a free-form rank string (case-insensitive; ignores parenthetical text and punctuation). Integrated into `openOverlay(n)` to set `#ovRankBadge.src` and toggle visibility.
- Assets: Uses existing files in `images/Ranks/` such as `Major.png`, `Sergeant.png`, `Lieutenant_colonel.png`, etc.
- Matching rules include common abbreviations: `Maj`, `Lt Col`, `Capt`, `Sgt`, `Cpl`, `L/Cpl`, `SWO`, `MWO`, plus officer generals. Also accepts full words like `sergeant` or variants like `Sgt (Tav)`.
### Staff undercommand right-side layout (2025-09-16)
- Purpose: In scenarios where a commander has personal staff, and a staff member has their own undercommands, allow viewing that staff’s undercommands in a compact, readable way without pushing the manager’s main tree down.
- Interaction:
  - Managers with staff still use the existing staff toggle on the manager node to show/hide personal staff.
  - For a staff node with undercommands, a right-side toggle appears on that staff card when the manager’s staff is visible. Clicking the toggle expands that staff’s own undercommands to the right of the staff.
  - Expanding one staff collapses any other expanded staff under the same manager (one-at-a-time rule).
- Layout:
  - Staff undercommands are placed to the right of the staff node in a vertical stack. Each child’s own subtree lays out normally beneath it (recursively), but the whole block is right-shifted.
  - `computePositions()` adds the needed width to avoid overlap with siblings by considering the staff block width plus the widest child subtree width.
  - `renderLinks()` draws elbow links from the right edge of the staff node to the top of each immediate child node.
- Data Access:
  - If the staff node is the top of the visible subtree (due to path/node access), the classic downward layout is used and the bottom toggle appears (right-side controls are only for when the staff is displayed as personal staff under a visible manager).
  - All visibility continues to honor Current_Data_Access rules (both path and anchor modes).

# New Database Project Structure

## Project Overview
This is a web-based organizational chart application built with HTML, CSS, JavaScript, and PHP. It features user authentication, data management, dashboard views, profile editing, and a knowledge base system.

## Technology Stack
- **Frontend**: HTML5, CSS3, JavaScript (Vanilla)
- **Backend**: PHP 7+
- **Database**: MySQL (hosted on InfinityFree)
- **Storage**: CSV files for data persistence
- **Authentication**: PHP sessions with MySQL user storage

## File Structure

### Root Directory
- `index.php` - Entry point, handles authentication-based redirects
- `app.js` - Core application logic (3980 lines)
- `auth.php` - Authentication and user management (684 lines)
- `check_auth.js` - Redundant authentication helper (42 lines)
- `save_data.php` - Data saving and file upload handling (671 lines)
- `style.css` - Main stylesheet (1801 lines)
- `structure.md` - This file
- `404.html` - Custom 404 error page
- `.htaccess` - Apache configuration

### HTML Pages
- `login.html` - User login interface
- `index2.html` - Main application interface (org chart, dashboard, data view)
- `setting.html` - User settings and profile management
- `knowledge.html` - Knowledge base viewer and editor (1761 lines)
- `feedback.html` - Feedback page template (header menu retained; body content cleaned for new content)

### Resource Directory
- `Resource/Abbr_2022.csv` - Abbreviations data (2756 lines)
- `Resource/glossary.csv` - Glossary definitions (2566 lines)
- `Resource/correction.csv` - Pending corrections for knowledge data

### Images Directory
- `images/favicon.png` - Application favicon
- `images/NA.png` - Default profile image
- `images/Profile_Photo/` - User profile photos
- Additional PNG files for various uses

## Key Components and Functions

### app.js - Core Application Logic

#### Authentication Functions
- `checkAuth()` - Verifies user session and redirects if unauthenticated
- `initApp()` - Initializes authentication and logout handlers

#### Data Access Control
- `recomputeVisibility()` - Filters data based on user access and role
  - Modes:
    - `path` (default): compare user's `data_access` path with each node's computed `Posting` via prefix match
    - `node`: show subtree under `data_access_anchor` node (includes staff)
- `matchesDataAccess(posting, access)` - Path-prefix match helper (HQ is ignored in compare)
- `getProcessedPath(posting)` - Processes posting paths for comparison

#### CSV Processing
- `parseCSV(text)` - Custom CSV parser handling quotes and newlines
- `rowsToObjects(rows)` - Converts CSV rows to object format
- `loadCSVText(text, recordHistory=true)` - Loads and processes CSV data

-#### Data Model
- `SCHEMA` - Canonical field definitions for people data
- `buildTree()` - Builds hierarchical organization structure
- `calculatePostings()` - Derives the `Posting` string for each node. Key rules:
  - Personal staff inherit the manager's Posting exactly (including a trailing `HQ` if present).
  - For all other nodes (including those below any staff), the rules are uniform:
    - Leaf nodes (no undercommands, no personal staff) inherit the manager's Posting with `HQ` removed.
    - For composing child postings, the parent's trailing `HQ` is removed before appending the child's own normalized `Appt`.
  - Commanders (have children or staff) add a trailing `HQ` to their own Posting.
  - Immediate-under-staff preservation:
    - If a node's manager is a personal staff, we keep the manager's trailing `HQ` when using it as the prefix. This ensures immediate undercommands show e.g., `Coy 1 HQ, Pl 1` and propagate the `HQ` in deeper descendants' prefixes.
    - Leaf nodes directly under a staff inherit their manager's Posting exactly (including `HQ`).
  - Root leaf nodes (no manager/staff/children) with `Appt` containing `comd`/`commander` normalize from `Appt` after removing the keyword.
  - Unit/number normalization:
    - Only `Sec`/`Pl`/`Coy`/`Det` force number after the unit (e.g., `Pl 2`).
    - `Bde`/`Div`/`Bn` abbreviate but keep original number position.
    - `Coy` phrasing like `Coy A` or `A Coy` is normalized and title-cased.
  - Commander synonyms (`CO`, `OC`, `GOC`, full phrases) are stripped from the node's own `Appt` before composing; final `Posting` is title-cased.
- `serializeForSave(arr)` - Prepares data for CSV export

#### Layout and Rendering
- `layoutAndRender()` - Main rendering pipeline
- `computePositions()` - Calculates node positions for org chart
- `renderNodes()` - SVG rendering of organization nodes
- `renderLinks()` - SVG rendering of connection lines

Link rendering updates (2025-09-16)
- Prefer straight vertical links where possible:
  - Single child under a manager draws a single straight vertical line.
  - Leaf-only stacks centered under the manager draw one vertical per child, and when all are aligned, a single spine is drawn.
  - Bus/elbow is used only when children include non-leaf subtrees or need horizontal distribution.
- Staff-right expansion links mirror the same rules: elbow/bus only when necessary; otherwise straight segments.

Layout stability (2025-09-16)
- Parent nodes are centered using a core subtree width that excludes right-side reservations from staff-right expansions, so the main vertical spine does not shift when expanding/collapsing staff undercommands to the right.

New behavior (2025-09-16): Staff undercommand right-side layout
- Staff nodes that themselves have undercommands now support a dedicated right-side expansion when they are displayed as personal staff under a visible manager whose staff is shown.
  - A small toggle appears on the right side of the staff node. Clicking it expands that staff’s immediate undercommands to the right of the staff node.
  - Only one staff’s undercommands can be expanded at a time per manager. Expanding one collapses the others automatically.
  - When the staff is not displayed as a personal staff (e.g., the user’s data access is anchored under that staff), the normal downward layout and bottom toggle are used as before.
  - Visibility always respects Current_Data_Access. If the manager is not visible in the current view, the staff’s right-side controls are suppressed and default behavior applies.
  - Right-side layout includes proper elbow links from the right edge of the staff node to each immediate child, using the standard link style for consistency with theme.
  - Layout engine accounts for the extra width needed by right-side expansions, so siblings don’t overlap.

New behavior (2025-09-17): Staff-of-Staff right-side toggle and list
- When a staff node (displayed as personal staff under a visible manager whose staff is shown) has its own personal staff, a second toggle appears near the right-side bus:
  - Position: just to the right of the vertical bus line that drops from the elbow center (a small offset to the right of that line, aligned near the top of the drop).
  - Interaction: clicking toggles visibility of that staff’s own personal staff.
  - Initial state: hidden at page load (state flag `_staffOfStaffVisible = false`).
- Layout when visible:
  - The staff’s personal staff are stacked vertically to the right of the bus line, beginning immediately below the new toggle.
  - The layout reserves horizontal width and pushes the undercommand children bus and children rows below this list to prevent any overlap.
  - Siblings and lower rows are pushed down as needed; computePositions() accounts for both width and height of this right-side list.
- Links:
  - No connection lines are drawn to the staff-of-staff list by design. Only the staff-right undercommand bus and child links are rendered, and those are routed below the list.
- Data Access:
  - Visibility honors Current_Data_Access and node/staff visibility rules (staff-of-staff list is only available in the right-side context, not when viewing that staff as a root via node anchor access).

#### History Management
- `pushHistory()` - Saves state for undo functionality
- `undo()` / `redo()` - Navigation through edit history

#### UI Components
- Dashboard views: CHART, DASHBOARD, DATA
- Profile overlay for editing personnel data
- Search functionality across name and other fields

### auth.php - Authentication Backend

#### Session Management
- Session initialization with secure cookie parameters
- Login/logout/check authentication status

#### User Management
- `add_user()` - Creates new user accounts
- `update_user()` - Modifies existing user data
- `delete_user()` - Removes user accounts
- `list_users()` - Retrieves user list

#### Role and Permissions
- `get_current_user_role()` - Gets current user's role
- `update_user_role()` - Updates user roles and data access (sanitized) and mode fields
- `get_user_data_access()` - Retrieves user's data access permissions (sanitized) and mode fields

Fields added to `users` (auto-created if missing):
- `data_access` TEXT (stored without any `HQ` tokens)
- `data_access_mode` VARCHAR(10) default `path` (values: `path`|`node`)
- `data_access_anchor` VARCHAR(128) nullable (required if mode=`node`)

#### Security Features
- Password hashing with bcrypt
- Optional AES-GCM encryption for stored passwords
- Session regeneration on login

### save_data.php - Data Persistence

#### Data Saving
- Main data save endpoint for people records
- CSV export functionality with canonical headers
- Photo upload handling with validation

#### Knowledge Base Management
- `save_correction()` - Stores user-submitted corrections
- `get_corrections()` - Retrieves pending corrections
- `approve_correction()` - Applies corrections to source CSVs (server-side role required: `admin` or `admin_knowledge`; updates strictly by `Serial` only)
- `deny_correction()` - Rejects and removes corrections (server-side role required; status updated strictly by `Serial` only)
 - `save_knowledge()` - Saves inline edits for Abbr/Glossary tables by matching on `Serial`, updating only the first two columns, and preserving all other columns (e.g., `star`).

#### File Operations
- CSV writing with proper escaping
- Image file management (upload, delete old files)
- Directory creation for uploads

### knowledge.html - Knowledge Base Interface

#### UI Components
- Tabbed interface: Abbr, Glossary, Correction, Review
- Search functionality for abbreviations and glossary
- Correction submission overlay
  - Suggest Correction view shows a top-left star icon (outline). It is filled gold only if the logged-in username exists in the row's `star` column. The star is hidden in other overlay sub-views (Pending/Modify/Suggest Better).

#### Data Loading
- `loadAbbrData()` - Loads abbreviations from CSV
- `loadGlossaryData()` - Loads glossary definitions
- `loadCorrections()` - Loads pending corrections

#### User Interactions
- `openSuggestionOverlay()` - Opens correction submission dialog
- `approveCorrection()` / `denyCorrection()` - Admin approval actions
- `filterAbbr()` / `filterGlossary()` - Client-side filtering

### setting.html - User Settings

#### Profile Management
- Username and password updates
- Profile information display
- Role and data access visualization

#### User Administration (Admin only)
- User list management
- Role assignment
- User creation/deletion
- Set Data Access:
  - Mode selector (Path / Node)
  - Path selector prevents inserting `HQ`
  - Node mode requires Anchor Node ID (Army No/ID)

#### Users Overlay: History Entry (2025-10-21)
- In `setting.html` `openUserSettings(user)`, the header now shows the username with a clock icon `⌚` immediately to its right.
- Clicking the clock icon clears the overlay content and shows a History view:
  - Adds a back arrow (top-left) that closes this History view and reopens `openUserSettings(user)`.
  - Title "History" is centered at the top.
  - Shows total session count and a list of sessions.
  - Serial numbering: latest session at the top is serial `1` (ascending order from top to bottom).
  - Each row displays: Serial • Date (GMT+6) • Time (GMT+6) • Duration.
  - Duration uses `end_time` if available; otherwise `last_seen` (heartbeat) to cover unclosed sessions.
  - Responsive (2025-10-22): serial column and gaps reduced on small screens; grid columns adapt (approx `40px 1fr 110px 110px` at narrow widths), date/time use ellipsis, duration right-aligned. A resize handler reapplies layout and is cleaned up on exit.

### Session Tracking (2025-10-21)
- Backend (`auth.php`):
  - Table `user_sessions` (auto-created): `id`, `user_id`, `session_token`, `start_time` (UTC), `last_seen` (UTC), `end_time` (UTC), `user_agent`, `ip`, `entry_url`.
  - Endpoints:
    - `POST action=session_start` — starts/resumes a per-tab session (identified by `session_token`).
    - `POST action=session_heartbeat` — updates `last_seen` periodically.
    - `POST action=session_end` — marks `end_time` on tab close/logout.
    - `POST action=get_user_sessions` — returns `{ total, sessions[] }` ordered by `start_time DESC`.
    - `GET action=logout` — force-closes all active sessions for the current user and destroys the PHP session.
    - `POST action=session_update_meta` — saves one-time client metadata for the active session (owner only).
    - `POST action=get_session_details` — returns a full session record including `client_meta` (owner or admin).
  - Access control: self or `admin` can fetch sessions for a user.
- Frontend (`app.js`):
  - `initSessionTracking()` is called after successful auth check.
  - Uses `localStorage` to share a single `session_token` and `current_session_id` across tabs/windows for the same browser profile.
  - Keeps ONE session across multiple pages and tabs until logout.
  - Sends `session_start` (resumes if already active) ONLY when the tab is visible; defers start until `document.visibilityState === 'visible'` (2025-10-31).
  - On `session_start`, if the previous session's `last_seen` is older than 7 minutes, the server automatically ends the old session at its `last_seen` and starts a NEW session (auto‑split on idle) (2025-11-04).
  - Heartbeats every 2 minutes but ONLY when the tab is visible; also triggers an immediate heartbeat on `visibilitychange` (when visible) and on `pagehide` using `sendBeacon` as a best-effort flush (2025-10-31).
  - Ends sessions only on explicit logout. No `beforeunload` handler is attached (page navigation does not close sessions).
- History overlay (`setting.html`):
  - Fetches `get_user_sessions` for the selected user.
  - Formats date/time in `Asia/Dhaka` (GMT+6) using `Intl.DateTimeFormat`.
  - Duration display: Uses server-provided `active` flag when available. Fallback: If `end_time` is missing and `last_seen` is within 7 minutes, show "Active" in neon green; otherwise show formatted duration using `end_time` or `last_seen` (2025-10-31).
  - Styling moved to `style.css` (2025-10-22): uses classes `.history-total`, `.history-list`, `.history-row`, `.history-serial`, `.history-date`, `.history-time`, `.history-duration` with responsive media queries.
  - Clicking a session row opens a new in-overlay view titled `Session Details` with a back arrow (top-left) that returns to the History list (2025-10-22). Functionality for details will be added later.

### Session Details (2025-10-22)
- Backend (`auth.php`):
  - `user_sessions` gains `client_meta LONGTEXT` to capture client-side info (JSON).
  - Endpoints: `session_update_meta`, `get_session_details` (see above).
- Frontend (`app.js`):
  - After `session_start`, collects client meta once per session and posts to `session_update_meta`.
- UI (`setting.html`):
  - On row click, renders `Session Details` view with centered subtitle `Session: <Weekday, DD Month YYYY, HH:MM AM/PM>`.
  - Shows summary (Status, Duration, Start, End/Last Seen) and client/server details (IP, Entry URL, Device/OS/Browser, Screen, Viewport, DPR, Timezone, Languages, Platform, Network, Hardware, Touch, Cookies, UA). Status uses a 7-minute idle cutoff to mark Active (consistent with backend) (2025-10-31).
  - Below the subtitle, action buttons are shown: `End Session` (visible only if currently Active) and `Delete Session` (with confirmation). Buttons match theme. (2025-10-31)
- Styles (`style.css`): classes `.session-details`, `.sd-title`, `.sd-subtitle`, `.sd-grid`, `.sd-item`, `.sd-key`, `.sd-val` with responsive layout.
  - Added `.sd-actions`, `.btn-session`, `.btn-danger-session`, `.sd-status-active`. (2025-10-31)

### Idle cutoff logic (2025-10-31)
- Backend (`auth.php`):
  - `get_user_sessions` now returns `active` boolean computed as: `!end_time && now - last_seen <= 7 minutes`.
  - `get_session_details` also includes `active` computed by the same rule.
- Frontend (`setting.html`):
  - Uses `sess.active` when present; otherwise applies the same 7-minute rule.

#### End-session grace (2025-10-31)
- Backend (`auth.php`): `end_session_by_id` enforces a grace window (default 60s). If `now - last_seen <= grace`, the session is not ended and replies with `Recent activity detected`. This ensures:
  - If any tab is still active, the session remains active.
  - If all tabs close and the user reopens quickly, the session remains the same (not split).

### Remember Me (Persistent Login) (2025-10-31)
- Backend (`auth.php`):
  - New table `user_remember_tokens` with `selector`, `token_hash`, `ua_hash`, `expires` (30 days).
  - On successful `login`, sets a `remember_me` cookie and stores the hashed token; also binds to user agent.
  - On every request, `try_remember_login()` runs after DB init: if no session but cookie exists and is valid, restores session and rotates token.
  - On `logout`, revokes tokens for the user, clears the cookie, and ends all active sessions for that user.
- Frontend: no change required; `auth.php?action=check` will report authenticated due to server-side auto-restore.

### Direct routing for remembered users (2025-11-10)
- `index.html` smart landing page checks `auth.php?action=check` and redirects:
  - If authenticated → `index2.html` directly.
  - Otherwise → `login.html`.
- `login.html` hides the form until the auth check finishes; if already authenticated, it redirects to the app without flashing the form.

### style.css - Styling

#### Layout
- Responsive design for desktop/tablet/mobile
- Grid and flexbox layouts
- Modal overlays and floating elements

#### Components
- Dashboard styling
- Form elements and inputs
- Navigation and tabs
- Animation and transitions

## Data Flow

1. **Authentication Flow**
   - User accesses `index.php`
   - Redirects to `login.html` if not authenticated
   - `login.html` posts to `auth.php?action=login`
   - On success, redirects to `index2.html`

2. **Data Loading**
   - `index2.html` loads `app.js`
   - `app.js` calls `checkAuth()` to verify session
   - Loads CSV data from `database.csv`
   - Applies data access filtering based on user role

3. **Data Saving**
   - Changes made in UI
   - Data serialized and posted to `save_data.php`
   - Server writes updated CSV to disk

4. **Knowledge Base**
   - Loads CSV files from Resource directory
   - User submits corrections via `save_data.php`
   - Admin reviews and approves via same endpoint (approval/denial require `admin`/`admin_knowledge`; approval applies to original CSV strictly by `Serial`)

## Security Considerations

- Session-based authentication
- Password hashing with bcrypt
- Data access filtering by organizational path OR by anchor subtree
- Server sanitizes `data_access` to remove any `HQ` tokens
- Role-based permissions (admin, admin_knowledge, co, etc.)
- Knowledge approvals/denials are server-checked for role and require `Serial` to match; no fallback on other fields
- File upload validation (MIME type, size limits)

## Notes

- Data is stored in CSV files for simplicity
- User authentication uses MySQL database
- Application supports responsive design across devices
- Knowledge base includes correction workflow for continuous improvement
- Admin users have elevated permissions for user management and corrections

## Recent Changes

### Feedback page cleanup (2026-02-09)
- `feedback.html`:
  - Left sidebar menu and right content area were cleared to be ready for new feedback content.
  - Removed unused Knowledge-base page JavaScript/overlays to avoid unnecessary code and prevent runtime errors.
  - Removed unused inline Knowledge/table/correction styles from the page to keep the file lightweight.
  - Renamed remaining Knowledge labels/classes/IDs to Feedback (page title, toolbar label, container classes, notification ID).
  - Added Feedback UI scaffold:
    - Left menu tabs: `Submit`, `My Feedback`.
    - Submit tab includes a basic table-based form and a submit button (UI only).
    - Styles moved/added under `style.css` (Feedback Page section).
  - Added Feedback saving/loading:
    - `feedback.csv` stores submissions.
    - Frontend submits to `save_data.php` action `save_feedback`.
    - `My Feedback` tab loads from `save_data.php` action `get_my_feedback` (filtered by logged-in `user_id`).
  - Header toolbar + hamburger menu overlay behavior remains intact; username still loads via `auth.php?action=check`.

### Exact Sequence Match Enhancement (2026-02-16)
- **Problem**: Queries with spaces like "of a " didn't prioritize exact sequence matches over random character matches.
- **Root Cause**: No special scoring for exact space-including sequences vs regular contains.
- **Solution Implemented**:
  - Added exact sequence detection for queries containing spaces
  - Higher score (18) for exact sequences vs regular contains (12)
  - Positioned between starts-with (16) and exact match (30)
- **Files Modified**: `knowledge.html`
  - Enhanced `matchScore()` function with exact sequence priority
  - Applied to both abbreviation and glossary search systems
- **Technical Details**:
  ```
  Query "of a " in "Air Power of a Nation":
  - Before: Regular contains score (12 × weight)
  - After: Exact sequence score (18 × weight)
  - Logic: Detects queries with spaces and rewards exact sequence matches
  ```

### Character Proximity Enhancement (2026-02-16)
- **Problem**: Short queries like "gs" weren't matching words like "Markings" where characters appear in order but not adjacent.
- **Root Cause**: Fuzzy matcher only allowed 1 edit distance, too restrictive for character proximity within words.
- **Solution Implemented**:
  - Enhanced fuzzy matching for short queries (2-3 characters)
  - Added character sequence detection: checks if all query chars appear in order
  - Maintains existing edit distance logic for longer queries
- **Files Modified**: `knowledge.html`
  - Enhanced `fuzzyMatch()` function with proximity detection
  - Applied to both abbreviation and glossary search systems
- **Technical Details**:
  ```
  Query "gs" in "Markings":
  - Before: No match (requires adjacent "gs")
  - After: Match found (g at position 4, s at position 7)
  - Logic: Sequential character detection for queries ≤ 3 chars
  ```

### Multi-Word Spacing Priority Enhancement (2026-02-16)
- **Problem**: Multi-word searches didn't prioritize exact spacing over non-spaced variants.
- **Root Cause**: All multi-word matches were treated equally regardless of spacing accuracy.
- **Solution Implemented**:
  - Added exact spacing detection for multi-word queries
  - Higher score (14) for exact spacing vs regular contains (12)
  - Maintains all existing scoring logic while rewarding spacing accuracy
- **Files Modified**: `knowledge.html`
  - Enhanced `matchScore()` function with spacing priority logic
  - Applied to both abbreviation and glossary search systems
- **Technical Details**:
  ```
  Multi-word "turn mov" search:
  - Exact spacing "turn mov" = 14 × weight
  - Non-spaced "turnmovement" = 8-12 × weight (depending on match type)
  - Position: Between contains (12) and starts-with (16)
  ```

### Bracketed Text Exact Match Enhancement (2026-02-16)
- **Problem**: Text inside parentheses `()` like "RAP" in "Regimental Aid Post (RAP)" was not considered an exact match.
- **Root Cause**: Exact match detection only checked full cell content, not bracketed substrings.
- **Solution Implemented**:
  - Enhanced exact match detection to include text inside parentheses
  - Extracts text from `()` and compares it to search query
  - Maintains all existing scoring logic while treating bracketed text as exact
- **Files Modified**: `knowledge.html`
  - Updated `matchScore()` function to detect bracketed exact matches
  - Applied to both abbreviation and glossary search systems
- **Technical Details**:
  ```
  New Logic: Extract text from \(text\) and compare to query
  Example: "Regimental Aid Post (RAP)" → "RAP" extracted → Exact match
  Score: 30 * weight (same as regular exact match)
  ```

### Exact Match Priority Enhancement (2026-02-16)
- **Problem**: Exact multi-word matches like "C of O" were not getting top priority over partial matches.
- **Root Cause**: Exact match score (20) was not high enough to outrank strong partial matches.
- **Solution Implemented**:
  - Increased exact match score from 20 to 30 for both primary and secondary fields
  - Maintains all existing scoring logic while giving exact matches clear priority
  - Preserves field weighting (primary field gets 2x weight)
- **Files Modified**: `knowledge.html`
  - Updated `matchScore()` function to prioritize exact phrase matches
  - Applied to both abbreviation and glossary search systems
- **Technical Details**:
  ```
  Before: Exact match = 20 * weight
  After:  Exact match = 30 * weight (50% increase)
  ```

### Text Breakup Bug Fix (2026-02-15)
- **Problem**: Multi-word highlighting was causing text to break up because each word's highlighting was overwriting previous word's highlights.
- **Root Cause**: Sequential processing of words in highlighting loop was creating overlapping `<mark>` tags that broke text continuity.
- **Solution Implemented**:
  - Changed from sequential word processing to batch processing approach
  - Collect all match positions first, then insert marks in reverse order
  - Prevents text breakup and maintains proper highlighting structure
- **Files Modified**: `knowledge.html`
  - Fixed `highlightNormalized()` function with batch processing approach
  - Maintains all highlighting functionality without text corruption
- **Technical Details**:
  ```
  Before: Process words sequentially → Text breaks up
  After: Collect all positions → Insert marks in reverse order → Text preserved
  ```

### Browser Hang Bug Fix (2026-02-15)
- **Problem**: Multi-word highlighting caused infinite loop and browser hang due to modifying the `lower` variable during regex iteration.
- **Root Cause**: In `highlightNormalized()`, the line `lower = outForThisWord.toLowerCase()` was corrupting the regex matching state.
- **Solution Implemented**:
  - Used separate variable `currentLower` to preserve original text state during iteration
  - Prevented modification of the variable being used for regex matching
  - Maintains all highlighting functionality without infinite loop
- **Files Modified**: `knowledge.html`
  - Fixed `highlightNormalized()` function to use `currentLower` instead of modifying `lower`
  - Applied same fix pattern to prevent similar issues in other highlighting functions
- **Technical Details**:
  ```
  Before: lower = outForThisWord.toLowerCase() // CORRUPTS STATE
  After:  var currentLower = lower; // PRESERVES STATE
  ```

### Multi-Word Highlighting Enhancement (2026-02-15)
- **Problem**: Multi-word search results were not highlighting matched words properly, making it hard for users to see why results were returned.
- **Solution Implemented**:
  - Enhanced `highlightPlain()` function to highlight each word separately
  - Enhanced `highlightNormalized()` function to support multi-word highlighting with normalized matching
  - Maintains backward compatibility with single-word searches
  - Preserves HTML entities and handles overlapping highlights
- **Highlighting Logic**:
  ```
  Query: "turn mov" → Words: ["turn", "mov"]
  Result: "Turning Movement" → "<mark>Turn</mark>ing <mark>Mov</mark>ement"
  ```
- **Files Modified**: `knowledge.html`
  - Updated `highlightPlain()` with word splitting and individual word highlighting
  - Updated `highlightNormalized()` with multi-word normalized highlighting
  - Applied to both abbreviation and glossary search result rendering

### Multi-Word Partial Search Enhancement (2026-02-15)
- **Problem**: When users search for partial words like "turn mov", no results appeared because system only looked for exact phrase "turn mov" instead of treating them as separate search terms.
- **Solution Implemented**:
  - Enhanced `performSearch()` to split query into individual words
  - Multi-word matching logic that requires ALL search words to be present in content
  - Enhanced `matchScore()` with multi-word scoring algorithm
  - Maintains backward compatibility with single-word searches
- **Search Logic**:
  ```
  Query: "turn mov" → Words: ["turn", "mov"]
  Match if ALL words found in content:
  - "turning movement" ✓ (contains both "turn" and "mov")
  - "turning" ✗ (only contains "turn", missing "mov")
  ```
- **Scoring Enhancement**:
  - Multi-word matches get cumulative scoring based on individual word matches
  - Each word contributes points based on match type (exact/contains/fuzzy)
  - Maintains field-weighted priority system
- **Files Modified**: `knowledge.html`
  - Enhanced `performSearch()` with word splitting and ALL-words matching
  - Updated `matchScore()` with multi-word scoring algorithm
  - Applied to both abbreviation and glossary searches

### Enhanced Search Priority System (2026-02-15)
- **Problem**: Search results didn't prioritize exact matches in primary fields (abbr/term) over matches in secondary fields (full_form/definition). Example: "Turning Movement" exact match in term field appeared after "Essential Vehicle Columns" where "turning movement" was only in definition.
- **Solution Implemented**:
  - Field-weighted scoring system with 2x priority for primary fields
  - Enhanced match types: Exact (20/10 pts), Starts with (16/8 pts), Contains (12/6 pts), Fuzzy (4/2 pts)
  - Primary field (abbr/term) gets double weight compared to secondary field
  - Maintains backward compatibility with existing search flow
- **Scoring Logic**:
  ```
  Primary Field (abbr/term):    Secondary Field (full_form/definition):
  - Exact match: 20 points      - Exact match: 10 points
  - Starts with: 16 points     - Starts with: 8 points  
  - Contains: 12 points        - Contains: 6 points
  - Fuzzy: 4 points           - Fuzzy: 2 points
  ```
- **Files Modified**: `knowledge.html`
  - Replaced `matchScore()` function with enhanced field-weighted version
  - Fixed corrupted `performSearch()` and `applyRowOrder()` functions
  - Applied same logic to both abbreviation and glossary searches

### Mobile Table Visibility Fix (2026-02-15)
- **Problem**: Intermittent issue on mobile devices where Knowledge page tables (Abbr/Glossary) were not visible when accessing the page directly, but worked after logout/login.
- **Root Cause**: Race condition between authentication check and data loading on mobile devices with slower connections.
- **Solution Implemented**:
  - Modified initialization sequence to wait for authentication completion before loading table data
  - Added 5-second timeout mechanism for authentication requests on mobile
  - Implemented fallback to cached session data if authentication times out
  - Added explicit table visibility enforcement after rendering
  - Enhanced error handling with user-friendly error messages in tables
- **Files Modified**: `knowledge.html`
  - Updated `loadUsername()` function with timeout and fallback logic
  - Modified `DOMContentLoaded` event to await authentication before data loading
  - Enhanced `loadAbbrData()` and `loadGlossaryData()` with mobile visibility fixes
  - Added error fallback messages for failed data loads

### Feedback storage (2026-02-09)
- `feedback.csv` (root): CSV headers:
  - `serial`, `username`, `user_id`, `name`, `type`, `subject`, `details`, `date`, `time`, `admin_reply`
- Backend (`save_data.php`):
  - `POST` JSON `{ action: "save_feedback", name, type, subject, details }`:
    - Requires authenticated session (`$_SESSION.user_id`, `$_SESSION.username`).
    - Appends a new row with auto-incremented `serial`, UTC `date/time`, and empty `admin_reply`.
  - `POST` JSON `{ action: "get_my_feedback" }`:
    - Requires authenticated session.
    - Returns only rows whose `user_id` matches the current session user.

### Feedback responsive UI improvements (2026-02-15)
- `feedback.html`:
  - Sidebar title now uses `.feedback-sidebar-title` (no inline style).
- `style.css` (Feedback Page section):
  - Sidebar title auto-hides on tablet/mobile to match Knowledge page behavior.
  - Sidebar menu becomes a horizontal scroll tab bar on smaller screens.
  - `My Feedback` table becomes a stacked card layout on small screens for readability.

### Feedback: Browse tab (2026-02-15)
- `feedback.html`:
  - Added new left-menu tab `Browse` (before `Submit` and `My Feedback`).
  - Browse tab shows a searchable table listing all feedback subjects (subject-only rows).
- Backend (`save_data.php`):
  - `POST JSON action=get_all_feedback` (authenticated) returns all feedback rows (latest first) for Browse.
- `style.css`:
  - Added small styles for Browse search input and left-aligned subject-only table.

### Settings: Admin Statistic + Feedback tabs (2026-02-15)
- `setting.html`:
  - Replaced previous `Appearance` and `Privacy` tabs with admin-only tabs:
    - `Statistic`
    - `Feedback` (shows pending count badge like `Feedback (1)` in red)
    - Pending badge count loads immediately on Settings page open for admins.
    - Feedback cards now include a red delete bin icon; clicking shows a confirmation overlay with Yes/No.
  - Both tabs use the same `.admin-only` visibility logic as the existing `Users` tab.
- Backend (`auth.php`):
  - `POST action=get_admin_statistics` (admin-only)
    - Supports `range`:
      - `1m`, `3m`, `6m`, `1y`
      - `this_year`, `last_year`
      - `custom` (requires `custom_start` and `custom_end` as `YYYY-MM-DD`)
      - `lifetime`
    - Returns:
      - Active users now (7-minute activity cutoff)
      - Top users by login count
      - Top users by total duration
      - Top feedback submitters (from `feedback.csv`)
      - Top correction submitters (from `Resource/correction.csv`, grouped by `abbr`/`glossary`)
- Backend (`save_data.php`):
  - `POST JSON action=admin_get_pending_feedback_count` (admin-only)
  - `POST JSON action=admin_get_feedback_list` (admin-only) with `filter`: `pending`|`old`
  - `POST JSON action=admin_save_feedback_reply` (admin-only) updates `feedback.csv` `admin_reply` by `serial`
  - `POST JSON action=admin_delete_feedback` (admin-only) removes a feedback row by `serial` from `feedback.csv`

Fixes (2026-02-15)
- Backend (`auth.php`): ensured `POST action=get_admin_statistics` exists and is reachable (was returning `Invalid request`).
- Styles (`style.css`): `.detail-input` is hidden by default for profile edit UI; admin tab dropdowns now explicitly set visible under `.admin-stat-controls` and `.admin-feedback-controls`.

- Knowledge Base (`knowledge.html`) tabs initialize immediately on page load. Data loads (`loadAbbrData`, `loadGlossaryData`) are non-blocking so users can switch between tabs right away.

### Data View columns (2025-10-17)
- Frontend (`app.js`): Data table headers updated to include `Religion`, `Punishment`, and `Marital Status` immediately to the right of `Cadre`.
- Filters: These three fields are added to the top filter's selectable columns and behave like existing columns (multi-select, supports "(Empty)").

### Dashboard STATE options (2025-10-17)
- Frontend (`index2.html`): Added new options under `STATE` dropdown: `Rank State`, `Arms State`, `Religion State`, `Blood Gp State`, `District State`, `Marital Status State`, `Med Cat State`.
- Frontend (`app.js`): Implemented `renderFieldCountList(fieldKey, containerId, opts)` used by these states to show name/count lists matching existing style.
  - Uses `getVisibleData()` so counts respect `Current_Data_Access`.
  - Splits comma-separated fields; shows `(Empty)` when value missing.
  - Rank normalization: parentheses stripped for grouping.

### Dashboard LIST box: Arms (2025-10-17)
- Frontend (`index2.html`): Added `Arms` option to right `LIST` primary dropdown. Added `#arms-dropdown-container` with `#arms-select` and results container `#arms-people-list`.
- Frontend (`app.js`):
  - `handleListSelectionChangeRight()` now handles `Arms` to show the arms dropdown and list.
  - `populateArmsDropdown()` builds unique Arms values (case-insensitive unique, original casing preserved) from `getVisibleData()`.
  - `displayArmsPeopleList()` renders people for the selected Arms with the same item template as other lists.

### Dashboard LIST box: Rank (2025-10-17)
- Frontend (`index2.html`): Added `Rank` option to `LIST` dropdown; added `#rank-dropdown-container` with `#rank-select` and `#rank-people-list`.
- Frontend (`app.js`):
  - `handleListSelectionChangeRight()` shows Rank dropdown/list and calls `populateRankDropdown()`.
  - `populateRankDropdown()` collects unique ranks from `getVisibleData()` with parentheses stripped for grouping.
  - `displayRankPeopleList()` filters by normalized rank and renders the list with clickable names.

### Dashboard LIST box: Other fields (2025-10-17)
- Frontend (`index2.html`): Added options `Religion`, `Blood Gp`, `Marital Status`, `District`, `Med Cat` to the `LIST` primary dropdown. Added matching dropdowns and list containers:
  - `#religion-select` in `#religion-dropdown-container`, results `#religion-people-list`
  - `#bloodgp-select` in `#bloodgp-dropdown-container`, results `#bloodgp-people-list`
  - `#marital-select` in `#marital-dropdown-container`, results `#marital-people-list`
  - `#district-select` in `#district-dropdown-container`, results `#district-people-list`
  - `#medcat-select` in `#medcat-dropdown-container`, results `#medcat-people-list`
- Frontend (`app.js`): Implemented populate/display pairs that use `getVisibleData()` and exact CSV headers:
  - `populateReligionDropdown()` / `displayReligionPeopleList()` → `Religion`
  - `populateBloodGpDropdown()` / `displayBloodGpPeopleList()` → `Blood Gp`
  - `populateMaritalDropdown()` / `displayMaritalPeopleList()` → `Marital Status`
  - `populateDistrictDropdown()` / `displayDistrictPeopleList()` → `Dist`
  - `populateMedCatDropdown()` / `displayMedCatPeopleList()` → `Med Cat`

### Bugfix (2025-10-18): Drivers second dropdown not showing
- Cause: `#list-select` change listener was only attached when entering Dashboard via `setActiveView()`, so on initial load the listener might not be bound.
- Fix (`app.js`): On `DOMContentLoaded`, bind `change` on `#list-select` (removing any prior handler), and if it already has a value, call `handleListSelectionChangeRight()` to render the correct secondary dropdown.

### Search visibility enforcement (2025-10-15)
- Frontend (`app.js`): Updated search on `index2.html` to obey `Current_Data_Access`.
  - Input handler uses `getVisibleData()` to build search pool so matches only include visible nodes.
  - Navigation buttons (prev/next) iterate over visible results only.
  - HUD bottom-right count (`#hud`) displays `Results: <visibleCount>` using `filterByVisibility(searchResults)`.
  - A helper `getVisibleSearchResults()` was added near the search section to centralize filtering.
  - No backend changes required; relies on existing `recomputeVisibility()` and `VISIBLE_NODE_SET`.

### Bugfix (2025-10-07): Plus icon not adding node on mobile/tablet without reload
- Root cause: The `+` SVG button only listened to `click`. On some touch browsers, `click` was not fired (or was canceled by gesture handlers), so `addNewSubordinate()` never ran; the new node only appeared after a later reload.
- Fix (in `app.js` `renderNodes()` where the plus is created):
  - Added a shared handler and wired `pointerdown`, `touchstart`, and `click` with `{ passive: false }` for touch to allow `preventDefault()`.
  - Stopped propagation and prevented default to avoid interference with pan/zoom.
  - Added a short re-entrancy guard to prevent double-add when multiple events fire.
  - Improved accessibility: set `cursor: pointer`, `role="button"`, `tabindex="0"`, and handle `Enter`/`Space` key.
  - No changes to saving logic; nodes render immediately on all devices and persist via `save_data.php` as before.

### Layout tweak (2025-09-17)
- Increased the length of the vertical link from a manager to the children bus when personal staff are hidden (no visible staff under the manager).
- New constant in `app.js` controls this: `NO_STAFF_BUS_RATIO` (default `0.7`).
  - It adjusts the bus Y position for the no-staff case in `renderLinks()` from midpoint (`0.5`) to a deeper drop: `busY = managerBottomY + (firstChildTop - managerBottomY) * NO_STAFF_BUS_RATIO`.
  - When staff are visible, the previous logic is unchanged: `busY = staffBlockBottom + V_GAP - BUS_CHILD_GAP`.
  - This change affects only the vertical line length; node positions and other gaps remain unchanged.

### Feature (2025-09-17): Count on staff acting as root
- When a staff node is displayed as a root (due to data access) or its manager is not visible, it now shows the total subtree count beside it, same style as commanders.
- Implemented in `app.js` `renderNodes()`: when `isStaff` and `_subordinateCount > 0` and acting-as-root, render `subordinate-count` with value `_subordinateCount + 1`.

### Dashboard tweak (2025-10-09)
- `renderCourseList()` now merges course labels that differ only by trailing numbers (e.g., `OBC-12`, `OBC-17`) and retains any parenthetical descriptors, combining their headcounts in the Course State view.
- `renderCadreList()` applies the same normalization so cadres like `JCSC-69`, `JCSC-70`, and `JCSC` display as a single entry with aggregated counts in the Cadre State view.
- `populateCourseDropdown()` and `populateCadreDropdown()` populate their dropdowns with the normalized labels, and `displayCoursePeopleList()` / `displayCadrePeopleList()` match using the same normalization so selections aggregate the correct records.

### Bugfix (2025-09-17): Staff-of-staff sometimes not visible
- Root cause: `renderNodes()` skipped rendering any staff when the manager's `_staffVisible` was false, even when the manager itself was a staff node. This suppressed second-level staff (staff-of-staff) sporadically depending on state order.
- Fix: Only suppress staff rendering when the parent is a non-staff manager with `_staffVisible === false`. If the parent is itself a staff, do not suppress. Code adjusted in `app.js` `renderNodes()` right after the function begins.
- Search upgraded for Abbr and Glossary:
  - Debounced input (250ms) to improve performance.
  - Fuzzy matching with tolerance for minor typos.
  - Match highlighting using `<mark>` in both columns, preserving clickable spans.
  - Result ranking: exact full-word matches first, then substring matches, then fuzzy-only matches.
  - Normalization-aware priority (2025-10-17): search now treats punctuation/space variations as the same for ranking.
    - Comparison uses normalized forms (lowercase and stripped of non-alphanumeric) for accuracy and priority.
    - Examples: typing `F Echelon` prioritizes rows like `F-Echelon`, `'F' Echelon`, and `F  Echelon` along with `F Echelon`.
  - Normalization-aware highlighting (2025-10-17): visual highlight also matches across punctuation/spacing, so entries like `F-Echelon` and `'F' Echelon` are highlighted when searching `F echelon`.
  - Golden (starred) rows remain grouped at the top; this order is preserved after filtering and ranking.
  - Golden background: rows where the logged-in username exists in the row’s `star` column are highlighted with a very mild gold background and stacked together at the top.
 - Star toggle behavior: when a star is toggled from the Suggest Correction overlay, the active search view is preserved. The table only refreshes to the full (unfiltered) list when the search input is cleared.
- Save functions (`saveAbbrData`, `saveGlossaryData`) now preserve the star column when editing abbr/glossary tables by including it from in-memory data, preventing data loss.
- Posting logic update (app.js): Root nodes with no manager/staff/undercommand and `Appt` containing `comd`/`commander` now have Posting computed by removing the keyword and normalizing phrasing (e.g., `Coy A Comd` → `A Coy`) with title case.
- Number placement rule refined: only `Sec`, `Pl`, `Coy`, and `Det` force numbers after the unit (e.g., `Pl 2`). Other units (e.g., `Bde`, `Div`, `Bn`) keep the original number position; only the unit keyword is abbreviated.
- Code cleanup: removed redundant `normalizeCoyNumber()`; all unit normalization is handled by a single helper.
 - Commander synonyms (`CO`, `OC`, `GOC`, full phrases) are stripped from Posting for all nodes' own appointment text; final Posting is title-cased.
 - HQ inheritance refined (2025-09-15):
   - Commanders with staff append `HQ` to their own Posting.
   - Personal staff inherit the manager’s Posting exactly (including `HQ`).
   - Non-staff leaf undercommands now inherit their manager’s Posting without the trailing `HQ`.
   - Children composing their own Posting already used the parent Posting with `HQ` removed.
- Staff-lineage Posting (2025-09-16):
  - Immediate undercommands of a staff member inherit that staff member’s full Posting exactly (including `HQ`).
  - Any deeper descendants under that staff keep the staff’s full Posting as a prefix before their own normalized `Appt`. We do not strip the embedded `HQ` from that prefix.
- Data Access improvements:
  - Sanitization: both frontend and backend strip `HQ` from any saved `data_access`.
  - New access modes: `path` (prefix match) and `node` (anchor subtree). Frontend (`setting.html`) adds mode selector and anchor field; backend (`auth.php`) persists `data_access_mode` and `data_access_anchor`; frontend (`app.js`) enforces visibility accordingly.
  - Anchor sync: when a person's `Army No` changes in `database.csv`, `save_data.php` updates any `users.data_access_anchor` that pointed to the old ID (only for users with `data_access_mode = 'node'`).
  - Auto re-render: after any successful save to `save_data.php`, `app.js` refreshes the current user's access from `auth.php` and re-renders the chart. This ensures anchor updates take effect immediately without reload.
  - Username propagation: when a user changes username via `auth.php?action=update_username`, the new username replaces all occurrences of the old one in the `star` column of `Resource/Abbr_2022.csv` and `Resource/glossary.csv` (case-insensitive), preserving starred items.

Settings (2025-09-16)
- Data Access dropdown in `setting.html` now reads from the correct `Posting` column in `database.csv` (index 15) instead of index 13. The dropdown options are built from sanitized posting segments (HQ removed), preserving existing selections by tail-matching.

UI/UX polish:
- Autofill fields use the app theme (no yellow) via CSS in `style.css` for WebKit and Firefox.
- Commander field (`ManagerID`) is editable only for `admin` in profile overlay; non-admins see it read-only.
- Security tab (Settings): username/password status messages auto-hide after 3 seconds and use yellow color.
- Org chart counts (subordinate and command team) are rendered right-aligned with reserved spacing; longer numbers expand left and layout reserves extra width so they don’t overlap adjacent nodes.
- On initial page load (chart view), if there is exactly one visible top-level commander, the viewport is centered to keep that commander at the top-center. No zoom or node positions are changed; subsequent view switches preserve the current viewport as before.
- Data and Dashboard views now strictly follow the org chart visibility rules. A unified helper (`getVisibleData` / `filterByVisibility` in `app.js`) uses `VISIBLE_NODE_SET` from `recomputeVisibility()` so Parade/Course/Cadre/Specialist/Driver lists and the Data table, filters, and row move actions only operate on visible nodes.
- Photo Upload Upgrade (2025-09-14):
  - Added square cropping UI using Cropper.js (`index2.html` adds modal `#cropperModal` and loads cropper scripts).
  - Frontend (`app.js`):
    - Removed 2MB limit; new limit is 100MB for source images.
    - Accepts JPEG/PNG/HEIC/HEIF/WEBP and some RAW extensions in the file input.
    - HEIC/HEIF are auto-converted client-side via `heic2any` before cropping.
    - Introduced cropping flow with 1:1 aspect ratio; then compresses to ≤ 100KB JPEG while maintaining quality.
    - Always uploads the processed JPEG named `<Army No>.jpg`.
  - Backend (`save_data.php`):
    - Increased max upload size to 100MB; broadened accepted MIME types.
    - Works with the processed JPEG from frontend; stores to `images/Profile_Photo/` and updates `database.csv` accordingly.
    - Old profile photo (if exists) is deleted when a new one is saved.

### Cache and Versions (2025-09-14)
- New `version.php` endpoint exposes last-modified timestamps for key assets as JSON:
  - `app_js`, `style_css`, `database_csv`, `abbr_csv`, `glossary_csv`.
  - Also supports `GET version.php?photo=<relative_path>` to return a single photo's version.
- `index2.html`, `knowledge.html`, `setting.html` now load `app.js` via `version.php` version (removed `Date.now()` busting) for stable caching.
- `app.js`:
  - `tryLoadDatabaseCsv()` consults `version.php` and uses `localStorage` (`db_csv_text` + `db_csv_version`). Only refetches `database.csv` when the version changes; otherwise uses cached CSV text. Falls back to cached or demo data on failure.
  - Profile photo cache-busting per file: maintains a `photoVersions` map persisted in `localStorage` (`photo_versions`). If a photo version is unknown, it queries `version.php?photo=...` and updates the displayed `img src` with `?v=<mtime>`.
  - After any successful data save, it refreshes local cache of `database.csv` and its version so the UI stays fresh without a page reload.
  - `knowledge.html`:
    - `loadAbbrData()` and `loadGlossaryData()` use `version.php` + `localStorage` (`abbr_csv_text`/`_version`, `glossary_csv_text`/`_version`) and only refetch when the version changes.
    - After `save_knowledge`/approval/denial, the corresponding loaders are called so the UI reflects updates immediately.

### Bugfix (2025-10-09): Profile photo stale on other devices
- Root cause: `openOverlay()` only refreshed unknown photo versions. Devices that had previously cached an older timestamp never revalidated and kept showing stale images.
- Fix: Added `revalidatePhotoVersion()` in `app.js` to query `version.php?photo=...` every time the profile overlay opens. If the server timestamp differs, the cached value in `photoVersions` is updated and the `img src` is refreshed to ensure the latest photo appears on all devices.
- Result: The app caches aggressively and only cache-busts the specific asset that changed. No manual browser reload is needed; data and images refresh automatically when updated.

### Update behavior (2025-10-20): Version check interval and CSS cache-busting
- Frontend (`app.js`):
  - The auto-update check via `version.json` now runs every 30 minutes (`30 * 60 * 1000`) instead of every 60 seconds.
  - When a new version is detected (`version.json.version` differs from `APP_VERSION`), the app proactively appends `?v=<latest>` to all `<link rel="stylesheet" href="...">` URLs that point to `.css` before triggering a hard page reload with `?v=<latest>` on the page URL.
  - Effect: Ensures both JavaScript and `style.css` are refreshed from the server after a new deployment, avoiding stale cached styles or scripts.

### Single-source versioning (2025-10-22): `version.json` is authoritative
- Frontend (`app.js`):
  - Removes hardcoded `APP_VERSION` string.
  - On load, fetches `version.json` and initializes `APP_VERSION` from it; also stores it in `sessionStorage` under `app_version`.
  - On detecting a newer version, saves `latest` to `sessionStorage` before reloading, so the next load uses the new version and avoids reload loops.
  - Behavior: You only update `version.json`; the client derives and persists the version automatically.

### Routing fix (2025-10-20): Serve version.json directly
- **.htaccess**:
  - Updated SPA rewrite allow-list to include `.json` so requests like `/version.json` are not redirected to `index.php`/`index2.html`.
  - Change: `RewriteCond %{REQUEST_URI} !\.(csv|json|css|js|png|jpg|jpeg|gif|ico|svg|woff|woff2|ttf|eot)$ [NC]`
- **Reason**: The auto-update check in `app.js` relies on `version.json` returning JSON; previously it was being redirected and failing the check.

New UI Elements:
- `#cropperModal` with `#cropperImage`, `#cropperConfirmBtn`, and `#cropperCancelBtn` (hidden by default; shown during cropping).
  - The cropper modal opens over the profile overlay (which remains open in edit mode). Outside taps/clicks do nothing; only Cancel or Crop and Upload close the cropper.
  - Upload progress modal (`#uploadProgressModal`) blocks background interactions; outside taps/clicks do nothing until upload completes.

### Bugfix (2025-10-18): Photo viewer close also closed profile overlay on touch
- **Cause**: The global `document.addEventListener('touchstart', ...)` overlay outside-click handler in `app.js` did not ignore the case when `#photoViewModal` was open. On some mobile browsers, the close button tap generated events that bubbled to the document and triggered the overlay close logic.
- **Fix (app.js)**:
  - In the overlay outside-touch handler (around `close overlay when clicking outside`), added a guard to return early if `#photoViewModal` is visible.
  - Added stop-propagation listeners on `#photoViewModal` itself to block bubbling (`touchstart` and `click`).
  - Added `touchstart` listener on `#photoViewCloseBtn` to stop propagation before `touchend` closes the photo viewer.
- **Files/sections**:
  - `app.js`: overlay outside-touch handler near lines ~3236–3255.
  - `app.js`: photo viewer modal handlers near lines ~3477–3510.
- **Behavior**: Tapping the red close button in the large photo view now only closes `#photoViewModal`. The underlying profile overlay (`#overlay`) remains open on mobile/tablet, matching desktop behavior.

### Enhancement (2025-10-18): Open large photo only when a real photo exists
- **Change**: The click handler for `#ovPhoto` in `app.js` now opens the large photo viewer only if the current `src` is not the default placeholder.
- **Details**:
  - Strips query parameters and checks filename against `images/default.png` and `images/NA.png` (case-insensitive).
  - If default image detected, the click does nothing; if a real photo path is set, `openPhotoViewer()` is called.
- **Files/sections**:
  - `app.js`: near the `#ovPhoto` click handler (~3510–3526).
- **Behavior**: Clicking on the default placeholder photo no longer opens the large viewer.

### Enhancement (2025-10-18): Edit Photo from extended view (crop/straighten)
- **Change**: Added an "Edit Photo" button centered under the image in the extended photo view (`#photoViewModal`).
- **Flow**:
  - Clicking "Edit Photo" closes the viewer and opens the cropper (`#cropperModal`) preloaded with the current image.
  - The cropper shows temporary rotate controls (⟲ Rotate / Rotate ⟳) for straightening via `Cropper.rotate()`.
  - Buttons are relabeled to "Discard Change" and "Save Edit" for this flow.
  - "Save Edit" compresses to ≤100KB JPEG and uploads with the same filename `<Army No>.jpg` (overwriting), updates UI, and reopens the viewer with the updated image.
  - "Discard Change" cancels editing and returns to the viewer unchanged.
- **Files/sections**:
  - `index2.html`: `#photoViewModal` adds `#photoEditBtn` below `#photoViewImage`.
  - `app.js`: new handler for `#photoEditBtn` (around ~3510–3622) reusing `openCropperWithSrc`, `compressCanvasToJpeg`, and `uploadCroppedPhotoWithProgress`.
- **Behavior**: Seamless photo editing from the extended view without leaving the profile overlay context.

### Bugfix (2025-10-18): Upload progress bar remained visible after Save Edit
- **Problem**: After editing a photo and showing the updated image in the extended view, the upload progress modal sometimes remained visible until the user closed overlays.
- **Fix (app.js)**:
  - In the edit-save flow for the viewer (around ~3608–3624), call `finishUploadProgressUI()` immediately after a successful upload to hide the progress bar.
  - Add safety hides for the progress modal when opening and closing the photo viewer (`openPhotoViewer()` and `closePhotoViewer()`), ensuring the bar is not left visible.
- **Files/sections**:
  - `app.js`: `openPhotoViewer()` (~3477–3497), edit-save handler (~3608–3624), `closePhotoViewer()` (~3499–3509).
- **Result**: After a successful edit, the progress bar is hidden, and the extended photo view shows the updated image without residual overlays.

### Feature (2025-10-18): Delete Photo from extended view
- **UI**: Added a red "Delete Photo" button left to "Edit Photo" in `#photoViewModal`.
- **Flow**:
  - Prompts confirmation.
  - Calls backend `save_data.php` with `{ action: 'delete_photo', army_no }`.
  - Backend deletes file under `images/Profile_Photo/` and clears the `Photo` cell for that Army No in `database.csv`.
  - Frontend updates `currentOverlayNode.Photo` and the small overlay image to default, closes the viewer, and shows a success notification.
- **Files/sections**:
  - `index2.html`: adds `#photoDeleteBtn` next to `#photoEditBtn`.
  - `app.js`: handler for `#photoDeleteBtn` (top of file wiring, uses `closePhotoViewer()` and toast).
  - `save_data.php`: new `delete_photo` action that updates CSV and deletes photo from disk.
- **Behavior**: Delete button is hidden when the displayed image is a default placeholder; only shown for real photos.

### Column rename (2025-09-16)
- Renamed CSV field `Svc Age` to `Joined Army` across the app.
  - Frontend `app.js`:
    - `SCHEMA` already includes `Joined Army` and legacy loading maps `Svc Age` → `Joined Army`.
    - Data table headers updated to display `Joined Army`.
    - `DEMO_CSV` header updated to use `Joined Army`.
    - New-entry default template now initializes `Joined Army` instead of `Svc Age`.
  - Frontend `index2.html`:
    - Profile overlay field updated to `data-key="Joined Army"` with label "Joined Army".
  - Backend `save_data.php`:
    - Canonical headers already include `Joined Army`. No changes required for regular saves.
    - Note: the optional `?action=convert` endpoint maps some legacy fields but does not yet map `Svc Age` → `Joined Army`; if you plan to run conversion on very old CSVs that still use `Svc Age`, update the legacy map accordingly first.

### Legacy header removal (2025-09-16)
- Removed all legacy header fallbacks and mappings. The app now strictly expects canonical headers as defined by `SCHEMA` in `app.js` and `$CANONICAL_HEADERS` in `save_data.php`.
  - `app.js`: `rowsToObjects()` no longer accepts legacy names like `Manager Army No`, `Arms/ Svcs`, or `Svc Age`.
  - `save_data.php`: the optional `?action=convert` now reads strictly by canonical headers (no legacy map).
  - `DEMO_CSV` header aligned to the canonical schema.

### Bugfix (2025-10-12): Preserve descriptors in unit-number normalization
- Problem: Complex phrases like `60 mm Mor Sec` were normalized to `Sec 60`, dropping descriptors (e.g., `mm Mor`).
- Fix (in `app.js` `calculatePostings()` helper `normalizeUnitWithNumber`):
  - Only reorder for simple two-token patterns (unit+number or number+unit).
  - For complex phrases with descriptors, abbreviate the unit keyword but preserve original order and descriptors.
- Result: `Sp Pl, 60 mm Mor Sec Comd` now composes to `Sp Pl, 60 Mm Mor Sec HQ` for the commander node; leaves under it inherit `Sp Pl, 60 Mm Mor Sec`.

### Columns added (2025-10-12): Email, Religion, Punishment
- Added three new fields to the canonical schema and backend headers: `Email`, `Religion`, `Punishment`.
- Frontend (`app.js`): `SCHEMA` now includes these keys so parsing, editing, and saving preserves them.
- Backend (`save_data.php`): `$CANONICAL_HEADERS` updated so CSV saves retain these columns.
- UI (`index2.html` profile overlay):
  - `Email` and `Religion` added at the end of `#personalData`.
  - `Punishment` added at the end of `#otherData`.
- No extra styling needed; existing `.detail-box` styles apply. The fields participate in edit/view modes and serialize with the rest of the data.

### Enhancement (2025-10-12): Auto-rename profile photo on Army No change
- Backend (`save_data.php`): before writing `database.csv`, if a row's `Army No` changed (detected by `Ser`), the server renames `images/Profile_Photo/<old>.jpg` → `images/Profile_Photo/<new>.jpg` when present and updates the row's `Photo` path accordingly.
- Frontend (`app.js`): when `Army No` is changed in the profile overlay, the in-memory `Photo` path is updated to `images/Profile_Photo/<new>.jpg` and the overlay image is refreshed so UI stays in sync.

### Enhancement (2025-10-12): District/House autocomplete and selection-only
- Frontend (`app.js`): Added `BANGLADESH_DISTRICTS`, `setupDistrictAutocomplete()` and `setupHouseAutocomplete()` to the profile overlay edit mode.
  - Dropdown opens on focus/click/typing in `Dist` field, filters as you type, supports arrow keys and Enter.
  - On blur: if no exact district was selected, the input reverts to previously saved value (if any) or clears.
- Identical behavior is applied to `House` (uses the same Bangladesh district list and rules).
- Save guard: During save, `Dist` and `House` are accepted only if they exactly match an item from the list; otherwise the field reverts to prior value and is not saved.
- Styles (`style.css`): `.autocomplete-list` and `.autocomplete-item` added to match the theme.

### Stabilization (2025-10-12): Autocomplete reliability across profiles
- Frontend (`app.js`):
  - `openOverlay()` now calls `resetAutocompleteBindings()` and re-initializes `setupDistrictAutocomplete()`, `setupHouseAutocomplete()`, and `setupCourseAutocomplete()` so dropdowns are available for every profile without a hard refresh.
  - Added `resetAutocompleteBindings()` to remove stale dropdown DOM and clear per-input binding flags before re-binding (overlay cloning was removing listeners).
  - Promoted helpers to global fallbacks (guarded by `typeof`) to avoid function-scope issues if earlier injections occurred inside other functions.

### Enhancement (2025-10-13): Cadre dropdown (same as Course)
- Frontend (`app.js`):
  - `getUniqueCadres()` aggregates unique values from `Cadre` column (comma-split, trimmed, case-insensitive unique).
  - `setupCadreAutocomplete()` mirrors Course behavior: opens on focus/click/typing and after comma, hides already-selected tokens, supports keyboard and touch.
  - Included in `resetAutocompleteBindings()` and initialized from both `openOverlay()` and Edit handler.
  - Empty-state UI: when there are no options, a disabled "No items" row is shown so the dropdown still appears.
  - Cleanup: Removed duplicate inline definitions of Cadre helpers to keep a single global source of truth and prevent `ReferenceError`.

### Enhancement (2025-10-13): Client auto-update (force refresh)
- Frontend (`app.js`):
  - Added an auto-update checker that polls `version.json` every 60s with `cache: 'no-store'` and reloads the page with a cache-busting `?v=<timestamp>` when a new version is detected.
  - `APP_VERSION` is defined in `app.js` (e.g., `2025-10-13-0151`) and is compared against `version.json`'s `version` field.
- Root file (`version.json`):
  - Simple JSON: `{ "version": "YYYY-MM-DD-HHMM" }`.
- Deployment steps to force all clients to refresh:
  1. Bump the version in `version.json`.
  2. Optionally bump `APP_VERSION` in `app.js` for clarity.
  3. Upload both files. Clients will auto-reload within 60 seconds.

### Fix (2025-10-13): Dropdown clipping and touch scrolling
- Frontend (`style.css`):
  - `.data-section` overflow changed from `hidden` to `visible` so `.autocomplete-list` can render outside the section border and not be clipped by the "Official Data" container.
- Frontend (`app.js`):
  - Reworked dropdown item touch handlers for `District`, `House`, `Course`, `Cadre`: use tap detection (`touchstart`/`touchmove`/`touchend`) so users can drag-scroll without unintended selection.
  - `.autocomplete-list` continues to use a high `z-index` to appear above overlay content.