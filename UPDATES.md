# What's new in Echo

A plain-language list of recent changes and **where to find each one in the app**.
Newest first. Each entry names what you'll see, then how to get there.

---

## 30 Nov – 3 Dec 2026

The new version is live. Most changes are small and spread across the app, so here is
where to look.

### Try these first (2 minutes)

1. **Vote on any poll.** You'll see confetti and a line like *"You're with the majority
   (62%)."* Below it, a card asks *"Curious what your friends think?"* with **Share link**,
   **Share as image** (a ready-made picture of the poll) and **Embed** (a code snippet for
   any website).
2. **Create a poll.** Instead of dropping you on the space's page, Echo opens your new poll
   with a **"Your poll is live"** card and the same share buttons. On the create screen,
   try the one-tap templates (Yes / No, Rate 1–5, Days of the week…) and **🎲 Surprise me**.
3. **Open a poll that has ended.** It offers **"Ask a follow-up"**, which starts a new poll
   in the same space with a link back to the old one.
4. **Come back after a poll you voted in ends.** Home shows a **"Results are in"** card:
   who won and whether you called it (*"Called it."* or *"You were outvoted, but you
   showed up."*). If you created the poll, it tells you how your poll ended.
5. **Settings → General:** pick a **theme flavor**. One is secret.

### New features

| What | Where |
|---|---|
| Share a poll as a link, an image card or an embed | Poll page header (share icon), and the card after you vote |
| Embed a poll on any website | Poll page → Embed. The embed votes in place and resizes itself. See README → *Embed a poll* |
| "Your poll is live" share card | Shown right after you create a public poll |
| "Ask a follow-up" | On any ended public poll |
| "Results are in" | Top of Home, once a poll you voted in or created has ended. Dismiss hides it |
| Poll discussions (comments) | Under the results of every public poll |
| Share into Echo from other apps | Install Echo as an app, then use your phone's Share menu on any link or headline. It opens *Create poll* pre-filled. Long-press the app icon for *New poll* / *Search* |
| Poll templates and 🎲 Surprise me | Create poll, above the options |
| Leave a space | Open a space you joined and tap **Joined**. Private spaces can't be left yet (see *Known limits*) |
| Share a space | Share icon next to Join on any public space |
| "Look around first" | First visit: one tap to the feed instead of a 6-step setup |
| Last-call highlight | Feed cards turn the time amber when a poll you haven't voted in closes within 6 hours |
| Theme flavors, stickers, Bit the frog | Settings → General (flavors). Profile → sticker book (14 stickers, some secret). Bit hops in now and then |
| Easter eggs | Not telling. Hints: type *ribbit*; tap the **Echo** wordmark five times; the Konami code; it snows in December |

### Things that now work properly

- **Polls close when they end.** Before, expired polls kept taking votes and feed cards never showed "Ended".
- **"Hide results until people vote" is respected everywhere.** Feed cards, the results link and the share image used to show the split anyway.
- **Vote receipts really check your vote.** Open a receipt: it verifies itself against your device's chain and says so. Before, it always said "verified" without checking.
- **The chain explorer shows rewritten history** (top-bar menu → Chain Explorer).
- **Search reaches the relay** and understands plurals ("games" finds "Game").
- **Creating a poll, a post or a space no longer fails or hangs** when the relay is slow. It's saved on your device first and publishes in the background.
- **Multiple-choice polls take several picks** in embeds and on the vote link.
- **Right after voting, results never show "0 votes".**
- **Light mode is readable.** Many labels and buttons were near-invisible (light grey on white).
- **Ukrainian:** many screens, messages and counts were still in English.
- **Screen readers:** icon-only buttons now have names.
- **"Clear All Data" warns you first** if your recovery phrase isn't saved, and Echo reminds you to back it up.

### Security

- **Posts, polls, comments and spaces rewritten by someone else are hidden.** Anyone on the
  network can overwrite any record, and the app never checked the author's signature. Now
  a record whose signature fails, or that's signed by someone other than its author, shows
  *"This post was changed by someone other than its author, so Echo hid it."*
- **Stored XSS in posts fixed.** A post could run code in other people's browsers.
- **File-read hole on relays closed.** `/gun/../../etc/...` could read files from the relay
  server. Now blocked by a path guard (see the note below).
- **Content-Security-Policy added**, and pages can't be framed by other sites (except embeds).
- **Chat attachments** from strangers can no longer run as web pages.
- **Private-poll invite codes** use a cryptographic random generator.

### What went wrong after the merge (1 Dec), and the fixes

Two changes from this batch emptied the live feed. Both were fixed on 1 Dec:

- **Removing `Gun.serve` from the relay** closed the file-read hole but also stopped the
  relay answering reads, so Home showed *"No content yet"*. Fixed in `8e05046` and
  `f306bed`: `Gun.serve` is back behind a guard that refuses `..` and file paths, query
  string included.
- **Returning signatures from the relay API** made the live app reject API posts. Reverted
  in `c945e27`. A likely cause, now fixed in this update: the app compared the post's
  signature version strictly (`=== 2`), so a version that came back as the text `"2"`
  failed verification and the post was treated as forged.

Also fixed in `8e05046`: Home crashed on startup in some cases (a bug from before this batch).

### Known limits (decisions for the team)

- **Invite codes for private polls are readable on the network.** They keep casual visitors
  out, not a determined person. The create screen now says so. Fix: store only hashes of
  the codes.
- **Per-post pseudonyms can be linked.** Every post carries the author's public key, so
  someone reading the network can tell which posts are from the same person. The profile
  setting now says so.
- **Karma can be set by anyone.** It's an unsigned number on the user's record.
- **Post images aren't covered by the author's signature**, so an image could be swapped.
- **Total votes on multiple-choice polls count picks, not people.**
- **Leaving a private space** would mean deleting its key on the device and losing access.
  Not built yet.

### How to check it yourself

```bash
npm install
npm run dev        # the app at http://localhost:5173
npm test           # 1,100+ unit tests
```

Full details are in the commit messages: `git log --oneline 771d8a6..master`.
