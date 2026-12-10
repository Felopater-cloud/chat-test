# Chat Test: setup guide

This gets the app running on your iPhone and your friend's Android phone. Everything here is free.
It takes about 15–20 minutes, and you only do it once.

There are 3 parts:
- **Part A, Firebase:** this is the "post office" that delivers the messages.
- **Part B, GitHub Pages:** this puts the app on the internet so it has a link.
- **Part C, phones:** you add the app to both home screens.

---

## Part A: Firebase (the message server)

**A1. Create a project**
Go to https://console.firebase.google.com and sign in with a Google account. Click **Create a project**
(it may say "Add project"), name it something like `chat-test`, and click through.
You can turn **Google Analytics off**, because the app doesn't need it.

**A2. Register a web app and copy its settings**
On the project's home page, click the **web icon `</>`** ("Add app" → Web). Give it a nickname (`chat-test-web`).
Do **not** tick "Firebase Hosting." Click **Register app**.
Firebase then shows a block of code containing `const firebaseConfig = { apiKey: ..., authDomain: ..., ... }`.
**Copy that whole `firebaseConfig` block and send it to Claude.** Claude will put it into `firebase-config.js` for you.
If you'd rather do it yourself, open `firebase-config.js` and replace each `PASTE_...` value with yours.
These values are not secret, so it's safe to share them in the chat.

**A3. Turn on anonymous sign-in**
In the left menu, open **Build → Authentication** and click **Get started**. Open the **Sign-in method** tab,
click **Anonymous**, switch it **on**, and click **Save**.
This gives each phone its own invisible account, so nobody needs an email or a password.

**A4. Create the database and add the safety rules**
In the left menu, open **Build → Firestore Database** and click **Create database**.
- Pick the **Standard** edition if it asks.
- Pick a location close to Egypt, such as `europe-west1` (Belgium) or `me-central1`. You can't change this later.
- Choose **Start in production mode**.

When it finishes, open the **Rules** tab and delete everything in the box. Then open `firestore.rules`
from this folder, copy all of it, paste it into the box, and click **Publish**.
These rules make sure only people using the app can read messages, and that nobody can fake or edit messages.

---

## Part B: Put the app online (GitHub Pages)

**B1. Create a free GitHub account**
Sign up at https://github.com if you don't have an account. Remember your username, because your link will be
`https://YOUR-USERNAME.github.io/...`.

**B2. Create a repository**
Click **+** (top right) → **New repository**. Name it `chat-test`, set it to **Public**
(free GitHub Pages needs a public repository), and click **Create repository**.

**B3. Upload the files**
On the new repository page, click **uploading an existing file**. Unzip `chat-test.zip` on your computer.
Open the `chat-test` folder, select **everything inside it** (including the `icons` folder), and drag it all into
the GitHub page. Don't upload the zip itself. Click **Commit changes**.

**B4. Turn on GitHub Pages**
In the repository, go to **Settings → Pages**. Under "Build and deployment," set Source to **Deploy from a branch**,
the branch to **main**, and the folder to **/ (root)**. Click **Save**.
After 1–2 minutes the page shows your link: `https://YOUR-USERNAME.github.io/chat-test/`.

**B5. Tell Firebase to trust your new link**
Back in Firebase, go to **Build → Authentication → Settings → Authorized domains**, click **Add domain**,
and type `YOUR-USERNAME.github.io` (just that, without `https://` or `/chat-test`). Click **Add**.
If you skip this step, the app shows an error saying the domain is not authorized.

---

## Part C: Put it on both phones

**Your iPhone**
1. Open the link in **Safari**. It must be Safari, not Chrome.
2. Tap the **Share** button (the square with an arrow pointing up).
3. Scroll down, tap **Add to Home Screen**, then tap **Add**.
4. Open **Chat Test** from your home screen. Type your name and your secret code.

**Your friend's Android phone**
1. Send him the link, for example on WhatsApp. He opens it in **Chrome**.
2. He taps the **⋮** menu → **Install app** (on some phones it says **Add to Home screen**).
3. He opens **Chat Test**, types his name and the **exact same secret code** as you.

Now send a message. It should appear on the other phone within about a second.

---

## If something goes wrong

| What you see | What to do |
|---|---|
| "Almost ready / Firebase isn't connected" | `firebase-config.js` still has the `PASTE_...` values. Do step A2. |
| An error mentioning `auth/operation-not-allowed` | Anonymous sign-in is off. Do step A3. |
| An error mentioning `auth/unauthorized-domain` or "domain" | Do step B5. |
| "Error: permission-denied" | The rules weren't published. Do the rules part of step A4 again. |
| GitHub link shows "404" | Wait 2 minutes and make sure `index.html` is at the top level of the repository, not inside a folder. |
| You don't see a change you just uploaded | Close the app completely and open it again (sometimes twice). |

## Good to know
- **Your chat is end-to-end encrypted.** Each phone locks every message with your secret code before sending it.
  Firebase, Google, GitHub and even you in the Firebase console only see scrambled text.
- **The secret code is the key.** Share it with your friend face to face (or by phone call), use at least 8 characters,
  and don't forget it. Without the exact code, the messages can't be read by anyone, including us.
- The app's code on GitHub is public, but it contains no messages and no secret code.
- The free Firebase plan easily covers two people chatting every day.
- This test version has no notifications yet, so you only see new messages when the app is open.
