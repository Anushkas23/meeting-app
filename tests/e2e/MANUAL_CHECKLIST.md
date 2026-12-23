# Manual Real-Device Test Checklist

Use this checklist before your live interview to verify Meetly on real devices and networks.
**Do not mark an item as passed without actually running it on real hardware.**

| Test Case | Status | Notes |
| --- | --- | --- |
| Laptop to phone communication (audio + video) | Not tested | |
| Two separate laptops | Not tested | |
| Different Wi-Fi networks | Not tested | |
| Wi-Fi to mobile data (cellular NAT) | Not tested | |
| Camera permission denied (shows error, retry works, audio-only still works) | Not tested | |
| Microphone permission denied (shows error, retry works, video/chat still work) | Not tested | |
| Temporary network loss (Wi-Fi toggled off for ~5s then back on) | Not tested | |
| Browser refresh mid-call (chat restored, call reconnects) | Not tested | |
| Unexpected tab closure (peer sees reconnecting then left after grace period) | Not tested | |
| Server restart (identities & chat restored from MongoDB when clients reconnect) | Not tested | |
| Third user attempting to join (sees `This meeting already has two participants.`) | Not tested | |
| Forced TURN relay test (`iceTransportPolicy: 'relay'` with Cloudflare TURN creds) | Not tested | Restore policy to `'all'` after test |
| Mobile responsive layout (portrait & landscape lobby, call, chat drawer) | Not tested | |
| Camera LED & microphone indicator stop immediately after leaving/ending | Not tested | |
| Host-only End Meeting stops both devices and permanently blocks link reuse | Not tested | |
