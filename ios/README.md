# librocast for iPhone

Native player from [plan 006](../project-memory/plans/006-iphone-app.md): sign in with your
librocast account, then every book with episodes shows up on **Inicio**; liked episodes go to
**Me gusta**. Playback keeps going with the screen locked, moves on to the next episode and
answers AirPods and lock-screen controls. In the full player, the speech bubble opens the
episode's transcript, which scrolls with the audio like song lyrics; tapping a line jumps
there. Transcripts are kept on the phone once loaded.

Requirements: Xcode 27, iOS 26 or later, your Apple ID in Xcode → Settings → Accounts (free
personal team; installs expire after seven days), Developer Mode on the iPhone.

## Your server and team

The server URL and signing team are build settings kept out of git:

```bash
cp ios/Config/Local.xcconfig.example ios/Config/Local.xcconfig
```

Set `LIBROCAST_SERVER_URL` to your deployment (write `https:/$()/host`, since `//` starts a
comment in xcconfig) and `DEVELOPMENT_TEAM` to your team ID. Without the file the app asks for
the server on the sign-in screen.

Signing in sends the account password once to `POST /api/app/sign-in`; the app keeps only the
device credential the server returns, in the Keychain. It appears in the web's Settings,
where you can revoke it.

## Run

```bash
open ios/Librocast.xcodeproj
```

Choose the iPhone as the run destination and Run.
