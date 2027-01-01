# Stories

Home opens Following. To browse Stories separately, leave **Hide Stories** off
and turn on **Show Stories tab**. Both switches are off by default.
**Hide suggestions and ads** is on by default and also applies to Story ads.

## Settings and navigation

| Given | When | Then |
| --- | --- | --- |
| I use the default settings | I open Following | I can use any Stories Instagram supplies. There is no separate Stories button. |
| **Hide Stories** is off | I turn on **Show Stories tab** | Stories appears after Home in the desktop sidebar or after Search in the mobile bottom bar. |
| I have the Stories tab enabled | I expand the desktop sidebar | **Stories** appears beside the icon. Clicking either opens the grid. The compact sidebar and mobile bar show only the icon. |
| I have the Stories tab enabled | I change **Block the Reels feed** | The Stories button stays available and appears only once. |
| I have the Stories tab enabled | I turn on **Hide Stories** | The tab, Story links, Stories row, and profile highlights disappear. Regular posts stay visible. |
| **Hide Stories** has disabled the **Show Stories tab** switch | I turn off **Hide Stories** | The tab switch becomes available again with my previous choice intact. |
| **Hide Stories** is on | I open a Story or highlight directly | I return to Following. |
| **Show Stories tab** is off | I open a bookmark for `/#jf-stories` | I return to Following. |

## Browsing the grid

| Given | When | Then |
| --- | --- | --- |
| I enabled the tab | I select Stories | The grid opens in the same browser tab. Stories is selected, Home is outlined, and hidden feed videos cannot play. |
| Instagram is still loading the Stories row | I open the grid | I see “Loading Stories…”. If posts arrive without a Stories row, I see “No Stories available.” |
| The grid shows a loading or empty message | Instagram supplies Story buttons | The message disappears and I can use Instagram’s own buttons, including **Your story** when available. |
| Instagram’s desktop row only contains other people’s Stories | I open the grid in Zen | I see those same Stories without an **Add to story** button. |
| I browse the grid in mobile Safari | A username is too long for one line | The name wraps below the avatar. I can scroll the last row above the bottom bar. |
| I opened a Story from the grid | I close Instagram’s viewer | I return to the grid. |
| I am on the grid | I select Home | I return to Following (`/?variant=following`). |
| I am on the grid | I turn off **Show Stories tab** or turn on **Hide Stories** | The grid closes and I return to Following. |

## Playback and ads

| Given | When | Then |
| --- | --- | --- |
| **Block the Reels feed** is on and Stories are visible | I open a regular Story or highlight | Instagram’s viewer and video controls work normally. |
| I am watching a Story on desktop | A preview on either side has an **Ad** or **Sponsored** badge | The preview disappears. My current Story keeps playing and the other previews stay visible. |
| An ad is playing and I can advance | Its account header shows **Ad** or **Sponsored** | Just Following hides and mutes the ad, then advances once using Instagram’s Next button or the mobile forward tap area. |
| I paused the desktop viewer or Next is unavailable | Just Following recognizes an ad | I see “Ad hidden”. The extension leaves playback paused if I paused it, and I can still close the viewer. |
| Instagram reuses the viewer after a hidden ad | A regular Story replaces the ad | The Story becomes visible and the extension restores any audio it muted. |
| I turn off **Hide suggestions and ads** | I watch Stories | Instagram displays and plays Story ads normally, even if the separate Stories tab is enabled. |

## Gotchas

- **Following may have no Stories row.** Turning off **Hide Stories** reveals
  what Instagram provides. The separate tab uses the row from Instagram’s
  default Home page and hides the rest of that feed.
- **Story creation depends on Instagram.** [Instagram’s Help Center](https://help.instagram.com/1257341144298972/)
  says posting a Story is unavailable on computers. Mobile Safari may show
  **Your story**. If you already have a Story, tapping it may open the viewer.
- **The grid depends on Instagram’s layout.** If the extension recognizes the
  Stories row but cannot safely rearrange it, the row keeps its native paging
  controls. Opening a Story can mark it as seen.
- **Ad detection depends on the badge.** An ad may appear briefly before its
  label loads. The words “Ad” or “Sponsored” in a caption or account name alone
  do not trigger a skip. Instagram may leave an empty space for a hidden
  desktop preview.
- **Check the entry point when debugging.** The grid uses `/#jf-stories`.
  Opening a direct `/stories/…` link skips the grid, so closing it can lead
  elsewhere. See the [content script](../extension/content.js),
  [viewer and grid tests](../tests/content.test.mjs), and
  [settings tests](../tests/popup.test.mjs).
