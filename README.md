# Connected Coach

Two people coach different college programs in one peer-hosted league. The host browser owns the schedule and shared results. Each coach plays in a separate native Coach slot. This experimental add-on loads the [original game](https://vitrilx.github.io/) directly from its publisher. No game files are included.

## Play together

1. On the host computer, open the Pages site, tap to start, and create a **College Head Coach** save. Reach the team screen in Year 1, Week 0 with the original 24 players. Use a new save for testing.
2. Open **Connected Coach** in the upper right. Choose **Host new league**, then **Copy invite link**. Send it privately to the other coach.
3. On the second computer or phone, open the link in a current Safari or Chrome browser. Tap to start. Choose a different program, enter the coach name, and select **Take the job**. Keep at least one inactive College Coach slot empty for the import. If the game reloads, tap to start again and open the slot shown.
4. Keep both browsers open and in the foreground. Manage each team normally. Once one coach finishes a week, the host waits for the other result. Return to the team screen to sync.
5. When the two programs meet, both coaches should tap **Play Head 2 Head** on their team screens. Playing the CPU for this fixture will block league advancement. If there is no meeting, both can vote for the same available week in the league panel. The home school runs the native game, even if the visiting school hosts the league. Return to Coach Mode after the final.

For the next session, use the original host device, browser profile, and site. Open the same save and select **Host again**. The other coach can use **Rejoin** or the same invite link. A phone works best in landscape with the screen awake. Messaging apps sometimes open links in a temporary browser. Open the link in your normal browser to keep your slot.

## Saving and privacy

- The league lives in IndexedDB on the host. The mod also keeps the coach slots in each browser and saves resume information locally. Clearing site data or using a private window can lose progress. Saves from the original domain do not automatically transfer to the Pages site.
- Each coach can use **Save checkpoint** at the team screen. The guest sends a copy of that connected slot to the host. Recovery imports the most recent matching checkpoint into a free slot. Keep independent native exports before experimenting. The mod does not migrate a host league to a different device.
- Only share the invite with someone you trust. It grants access to the guest seat and travels in a URL fragment. Signaling uses the public PeerJS service for signed connection descriptions and STUN for network discovery. Save data and gameplay use the direct WebRTC data channel. Peers can learn one another’s network addresses. The publisher’s live code runs on the launcher origin and can access this site's storage.
- If automatic pairing fails, both coaches can use **Use manual pairing** with the same invitation. Send the host's offer to the guest and return the answer. Repeat after a reload if needed. Some networks block direct connectivity. Try the same Wi-Fi network. There is no relay or always-on game server.

## Scope

The host reconciles schedules, results, standings, CPU rosters, school depth charts, injuries, in-season recruiting and postseason state. Staff and facility decisions remain in each native coach slot. Both coaches must confirm a matching final before a head-to-head result counts. The adapter uses the original game's Head 2 Head interface for possession and defense. No screen sharing or browser extension is required.

New College Head Coach leagues only. Career, NFL, coordinator starts, changing jobs and converting an existing midseason dynasty are outside this version. The guest begins with the chosen school's players and the host's starting staff and facilities as a template. Initial implementations of playoffs, recruiting, stat transfer and season transitions have automated coverage. A full live season across two devices has not been verified. Changes in the publisher's live game may break compatibility.

## Build and publish

Use Node 22 or newer. The project has no package dependencies.

```sh
npm run build
npm test
```

Publish the committed `docs/` folder as a static HTTPS site. On GitHub Pages choose **Deploy from a branch**, **main** and **/docs**. For a local host-only smoke test, serve that directory on localhost, for example with `python3 -m http.server 8000 --bind 127.0.0.1 --directory docs`. A phone needs a reachable HTTPS address. The site requires WebRTC, Web Crypto, gzip streams, IndexedDB and access to the original game's public web resources.

The launcher targets the public interfaces observed with [the upstream entry page](https://github.com/vitrilx/vitrilx.github.io/commit/04d99df46468a0ea5a9f9def593acb2d070944da). It follows the live publication. To add an entry point to a separate local checkout you control, use `node tools/integrate.mjs /path/to/checkout` and serve its new `connected.html` over localhost. This option leaves the original index intact.

## Verification

The default suite uses local simulated game APIs, browser storage and network channels. It tests home and away assignment, packet handling, reconnects, team ownership, voting, recruiting, duplicate results, byes, postseason brackets and season rollover. The launcher tests run the actual built script against a simulated page. For an optional private fixture run set `CONNECTED_COACH_FIXTURES` to an external folder containing `a.rbc`, `b.rbc`, `a2.rbc` and `t2.rbc` from compatible test schools. Keep save files and invite links out of the repository.
