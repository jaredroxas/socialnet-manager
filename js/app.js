// js/app.js

// ================================================================
// Section 1: Supabase Client Initialization
// ================================================================
// The supabase global object is made available by the CDN script
// loaded in the head element of index.html.
const { createClient } = supabase

const SUPABASE_URL = 'https://dkpdqsvqbuwmzptkndfj.supabase.co'
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_6QVAQttyKTRoYWjoteWhJA_LX_V0rhg'

const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)

// ================================================================
// Section 2: Application State
// ================================================================
// currentProfileId holds the UUID of the profile currently shown
// in the centre panel. It is null when no profile is selected.
// Every operation that acts on the selected profile checks this
// value before issuing a Supabase query.
let currentProfileId = null

// ================================================================
// Section 3: Helper Functions
// ================================================================

/**
 * setStatus(message, isError)
 * Displays a message in the status bar at the bottom of the page.
 * When isError is true, the bar turns red to alert the user.
 * When isError is false (default), the bar is blue.
 */
function setStatus(message, isError = false) {
  const bar = document.getElementById('status-message')
  const footer = document.getElementById('status-bar')
  bar.textContent = message
  footer.style.background = isError ? '#6b1a1a' : 'var(--clr-status-bg)'
  footer.style.color = isError ? '#ffcccc' : 'var(--clr-status-text)'
}

/**
 * clearCentrePanel()
 * Resets the centre panel to its default empty state.
 * Called after a profile is deleted or when a search returns no result.
 */
function clearCentrePanel() {
  document.getElementById('profile-pic').src = 'resources/images/default.png'
  document.getElementById('profile-name').textContent = 'No Profile Selected'
  document.getElementById('profile-status').textContent = '--'
  document.getElementById('profile-quote').textContent = '--'
  document.getElementById('friends-list').innerHTML = ''
  currentProfileId = null
}

/**
 * displayProfile(profile, friends)
 * Renders a profile object and its friends array into the centre panel.
 * profile: a row object from the profiles table.
 * friends: an array of name strings resolved bidirectionally.
 */
function displayProfile(profile, friends = []) {
  const pic = document.getElementById('profile-pic')
  pic.src = profile.picture || 'resources/images/default.png'
  pic.onerror = () => { pic.src = 'resources/images/default.png' }

  document.getElementById('profile-name').textContent = profile.name
  document.getElementById('profile-status').textContent = profile.status || '(no status)'
  document.getElementById('profile-quote').textContent = profile.quote || '(no quote)'
  currentProfileId = profile.id
  renderFriendsList(friends)
  setStatus(`Displaying ${profile.name}.`)
}

/**
 * renderFriendsList(friends)
 * Builds the friends list HTML inside the centre panel.
 * friends: an array of name strings.
 */
function renderFriendsList(friends) {
  const list = document.getElementById('friends-list')
  list.innerHTML = ''
  if (friends.length === 0) {
    list.innerHTML = '<p class="empty-state">No friends yet.</p>'
    return
  }
  friends.forEach(name => {
    const div = document.createElement('div')
    div.className = 'friend-entry'
    div.textContent = name
    list.appendChild(div)
  })
}

// ================================================================
// Section 4: CRUD Functions
// ================================================================

/**
 * loadProfileList()
 * Fetches all profile ids and names from Supabase, sorted by name,
 * and renders them as clickable rows in the left panel.
 */
async function loadProfileList() {
  try {
    const { data, error } = await db
      .from('profiles')
      .select('id, name, picture')
      .order('name', { ascending: true })

    if (error) throw error

    const container = document.getElementById('profile-list')
    container.innerHTML = ''

    if (data.length === 0) {
      container.innerHTML = '<p class="text-muted small fst-italic p-2">No profiles found.</p>'
      return
    }

    data.forEach(profile => {
      const row = document.createElement('div')
      row.className = 'profile-item'
      row.dataset.id = profile.id

      // Small circular thumbnail beside the name
      const thumb = document.createElement('img')
      thumb.className = 'list-thumb'
      thumb.src = profile.picture || 'resources/images/default.png'
      thumb.alt = profile.name
      thumb.onerror = () => { thumb.src = 'resources/images/default.png' }

      const span = document.createElement('span')
      span.textContent = profile.name

      row.appendChild(thumb)
      row.appendChild(span)
      row.addEventListener('click', () => selectProfile(profile.id))
      container.appendChild(row)
    })

  } catch (err) {
    setStatus(`Error loading profiles: ${err.message}`, true)
  }
}

/**
 * selectProfile(profileId)
 * Fetches the full profile data and friend list for the given UUID,
 * highlights the matching item in the left panel list, and renders
 * the profile in the centre panel.
 */
async function selectProfile(profileId) {
  try {
    // Highlight the active item in the profile list
    document.querySelectorAll('#profile-list .profile-item')
      .forEach(el => {
        el.classList.toggle('active', el.dataset.id === profileId)
      })

    // Fetch the full profile row by primary key
    const { data: profile, error: profileError } = await db
      .from('profiles')
      .select('*')
      .eq('id', profileId)
      .single()

    if (profileError) throw profileError

    // Fetch friends bidirectionally: rows where profile appears on either side
    const { data: friendRows, error: friendsError } = await db
      .from('friends')
      .select('profile_id, friend_id')
      .or(`profile_id.eq.${profileId},friend_id.eq.${profileId}`)

    if (friendsError) throw friendsError

    // Collect the UUIDs of the other side of each friendship
    const otherIds = friendRows.map(row =>
      row.profile_id === profileId ? row.friend_id : row.profile_id
    )

    let friendNames = []
    if (otherIds.length > 0) {
      const { data: nameRows, error: nameError } = await db
        .from('profiles')
        .select('name')
        .in('id', otherIds)
        .order('name', { ascending: true })

      if (nameError) throw nameError
      friendNames = nameRows.map(r => r.name)
    }

    displayProfile(profile, friendNames)

  } catch (err) {
    setStatus(`Error selecting profile: ${err.message}`, true)
  }
}

/**
 * addProfile()
 * Reads the name input, validates it is non-empty, inserts a new row
 * into profiles, reloads the list, and selects the new profile.
 * Handles the Postgres unique violation error (code 23505) separately
 * to provide a specific message instead of a generic database error.
 */
async function addProfile() {
  const nameInput = document.getElementById('input-name')
  const name = nameInput.value.trim()

  if (!name) {
    setStatus('Error: Name field is empty. Please enter a name.', true)
    return
  }

  try {
    const { data, error } = await db
      .from('profiles')
      .insert({ name })
      .select()
      .single()

    if (error) {
      // Postgres error code 23505 = unique_violation
      if (error.code === '23505') {
        setStatus(`Error: A profile named "${name}" already exists.`, true)
      } else {
        throw error
      }
      return
    }

    nameInput.value = ''
    await loadProfileList()
    await selectProfile(data.id)
    setStatus(`Profile "${name}" created successfully.`)

  } catch (err) {
    setStatus(`Error adding profile: ${err.message}`, true)
  }
}

/**
 * lookUpProfile()
 * Performs a case-insensitive partial name search using Supabase's
 * ilike filter. Returns the first match and selects it in the centre panel.
 */
async function lookUpProfile() {
  const query = document.getElementById('input-search').value.trim()

  if (!query) {
    setStatus('Error: Search field is empty. Please enter a name to search.', true)
    return
  }

  try {
    const { data, error } = await db
      .from('profiles')
      .select('id, name')
      .ilike('name', `%${query}%`) // % wildcard = partial match
      .order('name', { ascending: true })
      .limit(1)

    if (error) throw error

    if (data.length === 0) {
      setStatus(`No profile found matching "${query}".`, true)
      clearCentrePanel()
      return
    }

    await selectProfile(data[0].id)

  } catch (err) {
    setStatus(`Error looking up profile: ${err.message}`, true)
  }
}

/**
 * deleteProfile()
 * Deletes the currently selected profile from Supabase.
 * The ON DELETE CASCADE constraint on the friends table
 * automatically removes all friend rows referencing this profile.
 */
async function deleteProfile() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected. Click a profile in the list first.', true)
    return
  }

  const name = document.getElementById('profile-name').textContent

  // Optional: confirm before deleting
  if (!window.confirm(`Delete the profile for "${name}"? This cannot be undone.`)) {
    setStatus('Deletion cancelled.')
    return
  }

  try {
    const { error } = await db
      .from('profiles')
      .delete()
      .eq('id', currentProfileId)

    if (error) throw error

    clearCentrePanel()
    await loadProfileList()
    setStatus(`Profile "${name}" deleted. Friend relationships removed automatically.`)

  } catch (err) {
    setStatus(`Error deleting profile: ${err.message}`, true)
  }
}

/**
 * changeStatus()
 * Updates the status column for the current profile in Supabase
 * and immediately reflects the change in the centre panel.
 */
async function changeStatus() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const newStatus = document.getElementById('input-status').value.trim()

  if (!newStatus) {
    setStatus('Error: Status field is empty.', true)
    return
  }

  try {
    const { error } = await db
      .from('profiles')
      .update({ status: newStatus })
      .eq('id', currentProfileId)

    if (error) throw error

    document.getElementById('profile-status').textContent = newStatus
    document.getElementById('input-status').value = ''
    setStatus('Status updated.')

  } catch (err) {
    setStatus(`Error updating status: ${err.message}`, true)
  }
}

/**
 * changeQuote()
 * Updates the quote column for the current profile in Supabase
 * and immediately reflects the change in the centre panel.
 */
async function changeQuote() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const newQuote = document.getElementById('input-quote').value.trim()

  if (!newQuote) {
    setStatus('Error: Quote field is empty.', true)
    return
  }

  try {
    const { error } = await db
      .from('profiles')
      .update({ quote: newQuote })
      .eq('id', currentProfileId)

    if (error) throw error

    document.getElementById('profile-quote').textContent = newQuote
    document.getElementById('input-quote').value = ''
    setStatus('Quote updated.')

  } catch (err) {
    setStatus(`Error updating quote: ${err.message}`, true)
  }
}

/**
 * changePicture()
 * Updates the picture column with a new relative path and immediately
 * changes the src attribute of the profile image element.
 */
async function changePicture() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const newPicture = document.getElementById('input-picture').value.trim()

  if (!newPicture) {
    setStatus('Error: Picture field is empty.', true)
    return
  }

  try {
    const { error } = await db
      .from('profiles')
      .update({ picture: newPicture })
      .eq('id', currentProfileId)

    if (error) throw error

    document.getElementById('profile-pic').src = newPicture
    document.getElementById('input-picture').value = ''
    await loadProfileList() // refresh thumbnails in left panel
    setStatus('Picture updated.')

  } catch (err) {
    setStatus(`Error updating picture: ${err.message}`, true)
  }
}

// ================================================================
// Section 5: Friends Management
// ================================================================

/**
 * addFriend()
 * Looks up the friend's profile by name, validates the relationship,
 * and inserts a new row in the friends table.
 */
async function addFriend() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const friendName = document.getElementById('input-friend').value.trim()

  if (!friendName) {
    setStatus('Error: Friend name field is empty.', true)
    return
  }

  try {
    // Step 1: Resolve the friend's name to a UUID
    const { data: found, error: findError } = await db
      .from('profiles')
      .select('id, name')
      .ilike('name', friendName)
      .limit(1)

    if (findError) throw findError

    if (found.length === 0) {
      setStatus(`Error: No profile named "${friendName}" exists. Add that profile first.`, true)
      return
    }

    const friendId = found[0].id

    // Step 2: Prevent self-friendship
    if (friendId === currentProfileId) {
      setStatus('Error: A profile cannot be friends with itself.', true)
      return
    }

    // Step 3: Insert the friendship row
    const { error: insertError } = await db
      .from('friends')
      .insert({ profile_id: currentProfileId, friend_id: friendId })

    if (insertError) {
      if (insertError.code === '23505') {
        setStatus(`"${found[0].name}" is already in the friends list.`, true)
      } else {
        throw insertError
      }
      return
    }

    document.getElementById('input-friend').value = ''
    await selectProfile(currentProfileId) // re-render to show new friend
    setStatus(`"${found[0].name}" added as a friend.`)

  } catch (err) {
    setStatus(`Error adding friend: ${err.message}`, true)
  }
}

/**
 * removeFriend()
 * Looks up the friend's profile by name and deletes the friendship row.
 * Deletes both directions: profile_id/friend_id and friend_id/profile_id.
 */
async function removeFriend() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const friendName = document.getElementById('input-remove-friend').value.trim()

  if (!friendName) {
    setStatus('Error: Friend name field is empty.', true)
    return
  }

  try {
    // Resolve the name to a UUID
    const { data: found, error: findError } = await db
      .from('profiles')
      .select('id, name')
      .ilike('name', friendName)
      .limit(1)

    if (findError) throw findError

    if (found.length === 0) {
      setStatus(`Error: No profile named "${friendName}" exists.`, true)
      return
    }

    const friendId = found[0].id

    // Delete the canonical row (stored with LEAST/GREATEST normalization)
    // Try both directions since either could be the stored row
    const { error: e1 } = await db
      .from('friends')
      .delete()
      .eq('profile_id', currentProfileId)
      .eq('friend_id', friendId)

    const { error: e2 } = await db
      .from('friends')
      .delete()
      .eq('profile_id', friendId)
      .eq('friend_id', currentProfileId)

    if (e1 && e2) throw e1

    document.getElementById('input-remove-friend').value = ''
    await selectProfile(currentProfileId) // re-render to reflect removal
    setStatus(`"${found[0].name}" removed from friends list.`)

  } catch (err) {
    setStatus(`Error removing friend: ${err.message}`, true)
  }
}


/**
 * uploadAvatar()
 * Uploads the selected image file directly to Supabase Storage (avatars bucket),
 * then saves the returned public URL to profiles.picture.
 */
async function uploadAvatar() {
  if (!currentProfileId) {
    setStatus('Error: No profile is selected.', true)
    return
  }

  const fileInput = document.getElementById('input-avatar-file')
  const file = fileInput.files[0]

  if (!file) {
    setStatus('Error: No file chosen. Click Browse to select an image.', true)
    return
  }

  const ALLOWED = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/webp'])
  if (!ALLOWED.has(file.type)) {
    setStatus('Error: Unsupported file type. Use JPEG, PNG, GIF, or WebP.', true)
    return
  }

  if (file.size > 10 * 1024 * 1024) {
    setStatus('Error: File too large. Maximum size is 10 MB.', true)
    return
  }

  try {
    setStatus('Uploading image...')

    // Build a unique storage path: avatars/<profileId>_<timestamp>.<ext>
    const ext = file.name.split('.').pop().toLowerCase()
    const storagePath = `${currentProfileId}_${Date.now()}.${ext}`

    const { error: uploadError } = await db.storage
      .from('avatars')
      .upload(storagePath, file, { upsert: true, contentType: file.type })

    if (uploadError) throw uploadError

    // Get the public URL for the uploaded file
    const { data: urlData } = db.storage
      .from('avatars')
      .getPublicUrl(storagePath)

    const publicUrl = urlData.publicUrl

    // Save the public URL to the profiles table
    const { error: updateError } = await db
      .from('profiles')
      .update({ picture: publicUrl })
      .eq('id', currentProfileId)

    if (updateError) throw updateError

    // Update the centre panel image immediately
    document.getElementById('profile-pic').src = publicUrl

    // Reset the file input UI
    fileInput.value = ''
    document.getElementById('input-avatar-filename').value = ''

    await loadProfileList() // refresh thumbnails in left panel
    setStatus('Avatar uploaded and profile picture updated.')

  } catch (err) {
    setStatus(`Error uploading avatar: ${err.message}`, true)
  }
}


// ================================================================
// Section 6: Event Listener Setup
// ================================================================
document.addEventListener('DOMContentLoaded', async () => {

  // ── Left panel buttons ─────────────────────────────────────────
  document.getElementById('btn-add')
    .addEventListener('click', addProfile)

  document.getElementById('btn-lookup')
    .addEventListener('click', lookUpProfile)

  document.getElementById('btn-delete')
    .addEventListener('click', deleteProfile)

  // ── Right panel buttons ────────────────────────────────────────
  document.getElementById('btn-status')
    .addEventListener('click', changeStatus)

  document.getElementById('btn-quote')
    .addEventListener('click', changeQuote)

  document.getElementById('btn-picture')
    .addEventListener('click', changePicture)

  document.getElementById('btn-add-friend')
    .addEventListener('click', addFriend)

  document.getElementById('btn-remove-friend')
    .addEventListener('click', removeFriend)

  // ── Avatar upload ──────────────────────────────────────────────
  // Browse button opens the hidden file input
  document.getElementById('btn-avatar-pick')
    .addEventListener('click', () => document.getElementById('input-avatar-file').click())

  // Show chosen filename in the readonly text box
  document.getElementById('input-avatar-file')
    .addEventListener('change', e => {
      const f = e.target.files[0]
      document.getElementById('input-avatar-filename').value = f ? f.name : ''
    })

  document.getElementById('btn-avatar-upload')
    .addEventListener('click', uploadAvatar)

  // ── Enter key shortcuts ────────────────────────────────────────
  // Pressing Enter in the name field triggers Add Profile
  document.getElementById('input-name')
    .addEventListener('keydown', e => { if (e.key === 'Enter') addProfile() })

  // Pressing Enter in the search field triggers Look Up
  document.getElementById('input-search')
    .addEventListener('keydown', e => { if (e.key === 'Enter') lookUpProfile() })

  // Pressing Enter in the status field triggers Change Status
  document.getElementById('input-status')
    .addEventListener('keydown', e => { if (e.key === 'Enter') changeStatus() })

  // Pressing Enter in the quote field triggers Change Quote
  document.getElementById('input-quote')
    .addEventListener('keydown', e => { if (e.key === 'Enter') changeQuote() })

  // ── Initial data load ──────────────────────────────────────────
  await loadProfileList()
  setStatus('Ready. Select a profile from the list or add a new one.')
})