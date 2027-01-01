# Block the Reels feed

**Block the Reels feed** is on by default. It keeps Instagram’s global Reels
feed out of the way while letting you watch videos in Following and on profiles.
These scenarios assume the switch is on unless stated otherwise.

## Navigation and settings

| Given | When | Then |
| --- | --- | --- |
| I use Instagram on desktop or mobile | I open the sidebar or bottom bar | The global Reels button is hidden. The other buttons remain usable, and the mobile bar closes the gap. |
| I am on a profile | Instagram navigates to `/reels/` without reloading the page | Just Following conceals the feed and returns me to Following (`/?variant=following`). |
| I have Instagram open | I turn off **Block the Reels feed** | The Reels button returns without a reload. I can open the feed and play direct Reel links. Home still opens Following. |
| I turned blocking off | I reset the extension to its defaults | Reels blocking turns back on. |

## Opening the same Reel from different places

| Given | When | Then |
| --- | --- | --- |
| A post in Following links to Reel `ABC` | I open it within the current Instagram page | Instagram plays the Reel with its usual controls. |
| I am viewing a profile, even one I don’t follow | I open its Reels tab (`/alex/reels/`) | I stay on that account and can open its Reels. The global Reels button stays hidden. |
| Alex’s profile shows a collaboration linked to `/sam/reel/ABC/` | I open it within the current page | The Reel plays even though the link names a different account. |
| I start in a new tab | I open `/sam/reel/ABC/` or `/reel/ABC/` directly | I return to Following. |
| **Hide suggestions and ads** hid the only post linking to `ABC` in Following | Instagram navigates to `/reel/ABC/` | I return to Following. The hidden post did not grant access to the Reel. |
| I turned off **Hide Explore recommendations** | I browse Explore | Photos remain available. Recognized Reel thumbnails cannot open the Reels viewer. |
| I am on the search page | Instagram changes an existing link to point to `/reel/ABC/` | The link disappears without a page reload. |

## Video playback

| Given | When | Then |
| --- | --- | --- |
| I am in Following, on a profile, or watching a Story | A regular video starts | Instagram controls playback. Reels blocking leaves it alone. |
| I open `/p/ABC/` directly in a new tab | Instagram loads a standalone video | I return to Following, even though the URL looks like a regular post. |
| I open a mixed carousel at `/p/ABC/` | Instagram preloads a video while I view a photo | The post stays open and the video slide can play. |
| I am in the inbox | Instagram renders a standalone video inside a post and tries to play it | Just Following hides the post and pauses the video. |

## Gotchas

- **The exception follows the post ID.** Just Following remembers same-origin
  `/p/` and `/reel/` links in the main content of Following and profile pages,
  including Reels, Reposts, and Tagged tabs. It skips links inside content it
  hid. A link can qualify before you click it.
- **A reload clears those IDs.** Instagram can change URLs without loading a
  new document. The IDs survive those changes. A refresh or a new tab starts
  with an empty list, even for an account you follow.
- **Carousel detection depends on Instagram’s labels.** A post containing a
  video counts as standalone unless it has a control whose accessible label
  starts with `Go to slide `. A generic `Next` button is insufficient. Check the
  labels if a mixed carousel disappears.
- **Check the switches independently.** Turning off Reels blocking leaves
  Explore, Stories, and ad filtering at their saved settings. When debugging,
  compare the [content script](../extension/content.js) with the
  [behavior tests](../tests/content.test.mjs).
