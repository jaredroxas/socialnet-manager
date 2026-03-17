// ================================================================
// Section 1: Supabase Client Initialization
// ================================================================

const { createClient } = supabase

const SUPABASE_URL = "https://dkpdqsvqbuwmzptkndfj.supabase.co"
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_6QVAQttyKTRoYWjoteWhJA_LX_V0rhg"

const db = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY)

// ================================================================
// Section 2: Application State
// ================================================================

let currentProfileId = null

// ================================================================
// Section 3: Helper Functions (UI helpers)
// ================================================================

function setStatus(message,isError=false){

const bar=document.getElementById("status-message")
const footer=document.getElementById("status-bar")

bar.textContent=message

if(isError){
footer.style.background="#6b1a1a"
footer.style.color="#ffcccc"
}
else{
footer.style.background="#f8f9fa"
footer.style.color="#000"
}

}

// Clear center panel when no profile is selected
function clearCentrePanel(){

document.getElementById("profile-name").textContent="No Profile Selected"
document.getElementById("profile-status").textContent="—"
document.getElementById("profile-quote").textContent="—"
document.getElementById("friends-list").innerHTML=""

document.getElementById("profile-pic").src="resources/images/default.png"

currentProfileId=null

}

// Display profile info in center panel
function displayProfile(profile){

currentProfileId=profile.id

document.getElementById("profile-name").textContent=profile.name
document.getElementById("profile-status").textContent=profile.status || "—"
document.getElementById("profile-quote").textContent=profile.quote || "—"

document.getElementById("profile-pic").src=
profile.picture || "resources/images/default.png"

renderFriendsList(profile.friends)

}

// Render friend list
function renderFriendsList(friendString){

const box=document.getElementById("friends-list")
box.innerHTML=""

if(!friendString) return

const friends=friendString.split(",")

friends.forEach(friend=>{

const div=document.createElement("div")
div.textContent=friend.trim()
box.appendChild(div)

})

}

// ================================================================
// Section 4: CRUD Functions (Profiles)
// ================================================================

// Load profiles into left panel
async function loadProfileList(){

try{

const {data,error}=await db
.from("profiles")
.select("*")
.order("name",{ascending:true})

if(error) throw error

const list=document.getElementById("profile-list")
list.innerHTML=""

data.forEach(profile=>{

const div=document.createElement("div")

div.className="profile-item"
div.textContent=profile.name

div.addEventListener("click",()=>{
displayProfile(profile)
})

list.appendChild(div)

})

setStatus("Profiles loaded")

}catch(err){

setStatus("Error loading profiles",true)

}

}

// Add new profile
async function addProfile(){

const name=document.getElementById("input-name").value.trim()

if(!name){
setStatus("Enter a name first",true)
return
}

try{

const {error}=await db
.from("profiles")
.insert([{name:name}])

if(error) throw error

document.getElementById("input-name").value=""

setStatus("Profile added")

loadProfileList()

}catch(err){

setStatus("Error adding profile",true)

}

}

// Delete selected profile
async function deleteProfile(){

if(!currentProfileId){
setStatus("Select a profile first",true)
return
}

try{

const {error}=await db
.from("profiles")
.delete()
.eq("id",currentProfileId)

if(error) throw error

clearCentrePanel()
loadProfileList()

setStatus("Profile deleted")

}catch(err){

setStatus("Error deleting profile",true)

}

}

// Change status
async function changeStatus(){

if(!currentProfileId){
setStatus("Select a profile first",true)
return
}

const newStatus=document.getElementById("input-status").value

try{

const {error}=await db
.from("profiles")
.update({status:newStatus})
.eq("id",currentProfileId)

if(error) throw error

setStatus("Status updated")

loadProfileList()

}catch(err){

setStatus("Error updating status",true)

}

}

// Change picture
async function changePicture(){

if(!currentProfileId){
setStatus("Select profile first",true)
return
}

const pic=document.getElementById("input-picture").value

try{

const {error}=await db
.from("profiles")
.update({picture:pic})
.eq("id",currentProfileId)

if(error) throw error

setStatus("Picture updated")

loadProfileList()

}catch(err){

setStatus("Error updating picture",true)

}

}

// Change quote
async function changeQuote(){

if(!currentProfileId){
setStatus("Select profile first",true)
return
}

const quote=document.getElementById("input-quote").value

try{

const {error}=await db
.from("profiles")
.update({quote:quote})
.eq("id",currentProfileId)

if(error) throw error

setStatus("Quote updated")

loadProfileList()

}catch(err){

setStatus("Error updating quote",true)

}

}

// ================================================================
// Section 5: Friend Management Functions
// ================================================================

// Add friend
async function addFriend(){

if(!currentProfileId){
setStatus("Select profile first",true)
return
}

const friend=document.getElementById("input-friend").value.trim()

if(!friend){
setStatus("Enter friend name",true)
return
}

try{

const {data,error}=await db
.from("profiles")
.select("friends")
.eq("id",currentProfileId)
.single()

if(error) throw error

let currentFriends=data.friends || ""

let updated=currentFriends
? currentFriends + "," + friend
: friend

await db
.from("profiles")
.update({friends:updated})
.eq("id",currentProfileId)

setStatus("Friend added")

loadProfileList()

}catch(err){

setStatus("Error adding friend",true)

}

}

// Remove friend
async function removeFriend(){

if(!currentProfileId){
setStatus("Select profile first",true)
return
}

const friend=document.getElementById("input-remove-friend").value.trim()

if(!friend){
setStatus("Enter friend name",true)
return
}

try{

const {data,error}=await db
.from("profiles")
.select("friends")
.eq("id",currentProfileId)
.single()

if(error) throw error

if(!data.friends) return

let list=data.friends.split(",")

list=list.filter(f=>f.trim()!=friend)

let updated=list.join(",")

await db
.from("profiles")
.update({friends:updated})
.eq("id",currentProfileId)

setStatus("Friend removed")

loadProfileList()

}catch(err){

setStatus("Error removing friend",true)

}

}

// ================================================================
// Section 6: Event Listener Setup
// ================================================================

document.addEventListener("DOMContentLoaded",()=>{

document.getElementById("btn-add")
.addEventListener("click",addProfile)

document.getElementById("btn-delete")
.addEventListener("click",deleteProfile)

document.getElementById("btn-status")
.addEventListener("click",changeStatus)

document.getElementById("btn-picture")
.addEventListener("click",changePicture)

document.getElementById("btn-add-friend")
.addEventListener("click",addFriend)

document.getElementById("btn-remove-friend")
.addEventListener("click",removeFriend)

loadProfileList()

})
