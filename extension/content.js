(() => {
  'use strict';

  const storiesPath = '/#jf-stories';

  // One Instagram media decision, shared with routing, playback, and CSS.
  function markStandaloneVideo(article) {
    if (!article) return false;
    const standalone = !!article.querySelector('video') &&
      !article.querySelector('[aria-label^="Go to slide "]');
    article.toggleAttribute('data-jf-standalone-video', standalone);
    return standalone;
  }

  function postId(path) {
    return path?.match(/^\/(?:[^/]+\/)?(?:p|reel)\/([^/]+)\/?$/)?.[1];
  }

  function onlyChild(node, name) {
    const parent = node?.parentElement;
    return parent?.localName === name && parent.children.length === 1 ? parent : null;
  }

  function hide(node) {
    node?.setAttribute('data-jf-hidden', '');
  }

  function hideAncestors(node, selector) {
    for (let ancestor = node.parentElement?.closest(selector); ancestor; ancestor = ancestor.parentElement?.closest(selector)) hide(ancestor);
  }

  function updateStoriesTab(doc, origin, slot) {
    // Adding a child while Instagram hydrates the navigation can invalidate its markup.
    if (doc.readyState !== 'complete') return;
    const existing = doc.querySelector('[data-jf-stories-tab]');
    // Search precedes Reels in the bottom bar, but follows it in the desktop sidebar.
    const search = slot?.parentElement.querySelector('a[href="/explore/"]');
    const mobile = search && (slot.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_PRECEDING);
    const bar = search && doc.documentElement.dataset.jfRoute === 'stories-only' ? slot.parentElement : null;
    const previous = doc.querySelector('[data-jf-stories-bar]');
    if (previous !== bar) {
      previous?.removeAttribute('data-jf-stories-bar');
      bar?.setAttribute('data-jf-stories-bar', '');
    }
    bar?.querySelector('svg[aria-label="Home"]')?.setAttribute('data-jf-home-icon', '');
    doc.documentElement.toggleAttribute('data-jf-has-stories-bar', !!(bar && mobile));
    if (!search) return existing?.remove();
    const link = existing || doc.createElement('a');
    link.setAttribute('data-jf-stories-tab', mobile ? 'bottom' : 'sidebar');
    if (bar) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
    if (link.nextElementSibling === slot) return;
    link.setAttribute('aria-label', 'Stories');
    link.title = 'Stories';
    link.href = origin + storiesPath;
    slot.before(link);
  }

  // Recognize Instagram's navigation and entry points here, not in content.css.
  function updateEntryPoints(doc, origin, { blockReels, reelsAllowed, hideSimilar, hideStories, storiesEnabled, searchPage }) {
    const at = path => [path, `${origin}${path}`];
    let storiesSlot;
    for (const link of doc.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href');
      if (at('/reels/').includes(href)) {
        // The mobile bar spaces its slots evenly. Keep the two controls independent.
        const slot = onlyChild(onlyChild(onlyChild(link, 'div'), 'span'), 'div');
        if (blockReels) {
          hide(link);
          hide(slot);
        }
        if (storiesEnabled && slot) storiesSlot = slot;
      }
      if (!reelsAllowed && ([...at('/reel/'), ...at('/reels/')].some(prefix => href.startsWith(prefix)) ||
        href.endsWith('/reels/') || (href.includes('/reel/') && link.closest('main')))) hide(link);
      if (hideStories && at('/stories/').some(prefix => href.startsWith(prefix))) {
        hide(link);
        hideAncestors(link, '[role="menu"]');
      }
    }
    updateStoriesTab(doc, origin, storiesSlot);
    for (const icon of doc.querySelectorAll('svg[aria-label="Reel"], svg[aria-label="Reels"], svg[aria-label="Clip"]')) {
      if (!reelsAllowed) hideAncestors(icon, 'a');
    }
    for (const icon of doc.querySelectorAll('svg[aria-label="Similar accounts"]')) {
      if (hideSimilar) hideAncestors(icon, 'button, [role="button"]');
    }
    if (hideStories) {
      for (const rail of doc.querySelectorAll('[aria-label="Stories"]')) hide(rail);
      for (const story of doc.querySelectorAll('[role="button"][aria-label^="Story by "]')) {
        hideAncestors(story, 'ul');
        const list = story.closest('ul');
        if (list) hideAncestors(list, '[role="presentation"]');
      }
    }
    // Explore loads beside the native search widget, before any post links exist.
    for (const loader of searchPage ? doc.querySelectorAll('main [role="progressbar"]') : []) {
      for (let column = loader.parentElement; column; column = column.parentElement) {
        if (column.matches('main > div > div') && !column.querySelector('input, [role="search"]')) {
          hide(loader);
          break;
        }
      }
    }
  }

  function classify(url, settings, allowedPosts, doc) {
    const path = url.pathname;
    const following = path === '/' &&
      url.searchParams.getAll('variant').length === 1 &&
      url.searchParams.get('variant') === 'following';
    const stories = path.startsWith('/stories/');
    const profile = path.match(/^\/([^/]+)\/(?:(?:reels|reposts|tagged)\/)?$/)?.[1].toLowerCase();
    const profilePage = !!profile && !['accounts', 'direct', 'explore', 'reel', 'reels', 'stories'].includes(profile);
    const post = postId(path);
    const allowedPost = !!post && allowedPosts.has(post);
    const reelsAllowed = !settings.blockReels || following || profilePage || allowedPost;
    const searchPage = settings.hideExplore && ['/explore/', '/explore/search/'].includes(path);
    const blocked = (settings.hideStories && stories) || (settings.blockReels && /^\/p\/[^/]+\/?$/.test(path) && !allowedPost && !!doc.querySelector('article[data-jf-standalone-video]')) ||
      (path === '/' && !following) ||
      (settings.blockReels && /^\/reels?(?:\/|$)/.test(path) && !allowedPost) ||
      (settings.blockReels && /^\/[^/]+\/reels?(?:\/|$)/.test(path) && !profilePage && !allowedPost) ||
      (settings.hideExplore && path.startsWith('/explore/') && !searchPage);
    const name = blocked ? 'redirecting'
      : following ? 'following' : profilePage ? 'profile' : stories ? 'stories' : searchPage ? 'search' : 'other';
    return { name, following, profilePage, reelsAllowed, searchPage, blocked };
  }

  function storyRail(doc) {
    // Instagram puts the Next button beside the scrollable list inside story_tray.
    const tray = doc.querySelector('main [data-pagelet="story_tray"], main [aria-label="Stories"]');
    if (tray?.querySelector('button, [role="button"], a[href*="/stories/"]')) return tray;
    const list = doc.querySelector('main [role="button"][aria-label^="Story by "]')?.closest('ul');
    return list?.closest('[role="presentation"]') || list;
  }

  function storyTrack(rail) {
    if (!rail) return;
    // On mobile the buttons are direct siblings. Horizontal padding reserves
    // space for the Stories that Instagram has not mounted yet.
    const row = rail.querySelector('[role="button"][aria-label^="Story by "]')?.parentElement;
    if (row?.style.flexDirection === 'row' && row.style.paddingLeft && row.style.paddingRight &&
        rail.contains(row.parentElement)) {
      return { list: row, carousel: row.parentElement, end: 'row' };
    }
    const list = rail.querySelector('ul > li [role="button"]')?.closest('ul');
    const carousel = list?.closest('[role="presentation"]')?.parentElement;
    const spacer = list?.firstElementChild;
    // The one-pixel spacer sits at the end of the track, even when only a
    // few buttons are mounted. Remeasure only when the track changes.
    const end = carousel && rail.contains(carousel) && spacer?.childElementCount === 0 &&
      spacer.style.width === '1px' && spacer.style.transform;
    if (end) return { list, carousel, end };
  }

  function updateStoryGrid(doc, rail) {
    const { list, carousel, end } = storyTrack(rail) || {};
    if (list?.getAttribute('data-jf-grid') === end && carousel?.hasAttribute('data-jf-carousel')) return;

    const previous = doc.querySelector('[data-jf-carousel]');
    previous?.style.removeProperty('--jf-tray-width');
    previous?.removeAttribute('data-jf-carousel');
    doc.querySelector('[data-jf-grid]')?.removeAttribute('data-jf-grid');
    if (!list) return;
    const width = (end === 'row' ? carousel : list).scrollWidth;
    if (!width) return;
    // Instagram virtualizes the row based on this container's width. Let it
    // render the full track, then wrap the same buttons within the screen.
    carousel.style.setProperty('--jf-tray-width', width + 'px');
    carousel.setAttribute('data-jf-carousel', '');
    list.setAttribute('data-jf-grid', end);
    // The mobile tray refreshes the visible range on scroll, not on resize.
    if (end === 'row') carousel.dispatchEvent(new Event('scroll'));
  }

  function updateStoriesPage(doc, active) {
    if (!doc.body) return;
    let panel = doc.querySelector('[data-jf-stories]');
    const rail = active ? storyRail(doc) : null;
    const previous = doc.querySelector('[data-jf-rail]');
    if (rail !== previous) {
      previous?.removeAttribute('data-jf-rail');
      rail?.setAttribute('data-jf-rail', '');
    }
    updateStoryGrid(doc, rail);
    if (!active) return panel?.remove();
    if (!panel) {
      panel = doc.createElement('section');
      panel.setAttribute('data-jf-stories', '');
      const heading = doc.createElement('h1');
      heading.textContent = 'Stories';
      panel.append(heading);
      doc.body.prepend(panel);
    }
    let status = panel.querySelector('[role="status"]');
    if (rail) return status?.remove();
    if (!status) {
      status = doc.createElement('p');
      status.setAttribute('role', 'status');
      panel.append(status);
    }
    const message = doc.querySelector('main article') ? 'No Stories available.' : 'Loading Stories…';
    if (status.textContent !== message) status.textContent = message;
  }

  function updateWordmark(doc, following) {
    for (const link of doc.querySelectorAll('[data-jf-wordmark]')) {
      // The URL can change before Instagram removes the outgoing feed header.
      if (link.textContent.replace(/\s/g, '') === 'BackFollowing' &&
          link.querySelector('svg[aria-label="Back"]')) continue;
      link.removeAttribute('data-jf-wordmark');
      link.removeAttribute('aria-label');
    }
    for (const back of following ? doc.querySelectorAll('a[href] svg[aria-label="Back"]') : []) {
      const link = back.closest('a');
      if (link.pathname !== '/' || link.hasAttribute('data-jf-wordmark') || link.hasAttribute('aria-label') ||
        link.textContent.replace(/\s/g, '') !== 'BackFollowing') continue;
      // CSS paints the wordmark without adding children to React's tree.
      link.setAttribute('data-jf-wordmark', '');
      link.setAttribute('aria-label', 'Instagram');
    }
  }

  function hideExplorePosts(doc) {
    for (const tile of doc.querySelectorAll('main a[href^="/p/"]')) {
      let branch = tile;
      while (branch.parentElement && !branch.parentElement.matches('main') && !branch.parentElement.querySelector('input, [role="search"]')) branch = branch.parentElement;
      hide(branch);
    }
  }

  function storyVisible(node) {
    // The Home feed stays mounted behind the viewer and has its own ads and controls.
    return !node.closest('article, [hidden], [inert], [aria-hidden="true"]') &&
      node.checkVisibility?.({ checkOpacity: true, checkVisibilityCSS: true }) !== false;
  }

  function isStoryAdLabel(node) {
    return ['Sponsored', 'Ad'].includes(node.textContent.trim()) && storyVisible(node);
  }

  function hasStoryAdLabel(header) {
    return [...header.querySelectorAll('span, div')].some(node =>
      !node.closest('a') && !node.querySelector('a') && isStoryAdLabel(node));
  }

  function hideStoryAdPreviews(frame) {
    // Desktop previews are links. The badge follows the author in place of the timestamp.
    for (const preview of frame.querySelectorAll('a[href*="/stories/"]')) {
      if (!preview.pathname.startsWith('/stories/') || !preview.querySelector(':scope > img')) continue;
      const badge = preview.querySelector(':scope > div > span:last-child');
      if (badge?.previousElementSibling?.textContent.trim() && isStoryAdLabel(badge)) hide(preview);
    }
  }

  function storyNext(frame) {
    for (const icon of frame.querySelectorAll('[aria-label="Next"]')) {
      const button = icon.closest('button, [role="button"]');
      if (button && !icon.closest('a, [aria-disabled="true"], [disabled]') && storyVisible(icon)) return button;
    }
  }

  function storyAd(doc) {
    // Stop at the account row. The media and captions can contain the same words.
    for (const control of doc.querySelectorAll('section [aria-label="Pause"], section [aria-label="Play"]')) {
      if (!storyVisible(control)) continue;
      const frame = control.closest('section');
      hideStoryAdPreviews(frame);
      let header = control.parentElement;
      while (header !== frame && !header.matches('header') && !header.querySelector('a[href]')) header = header.parentElement;
      if (header !== frame && !header.querySelector('video') && hasStoryAdLabel(header)) {
        const next = control.matches('[aria-label="Pause"]') ? storyNext(frame) : null;
        return { frame, header, next };
      }
    }

    // Mobile groups the account row and the two empty tap areas inside one Story.
    for (const icon of doc.querySelectorAll('[aria-label="Close"]')) {
      const close = icon.closest('button, [role="button"]');
      const header = close?.parentElement;
      if (!header?.querySelector('[aria-label="Menu"]') || !header.querySelector('a[href]') ||
          !storyVisible(close) || !hasStoryAdLabel(header)) continue;
      for (let frame = header.parentElement; frame && !frame.matches('main, body, html'); frame = frame.parentElement) {
        const taps = frame.querySelectorAll('[role="presentation"] > div:empty:first-child + div:empty:last-child');
        if (!taps.length) continue;
        const next = [...taps].find(tap => !tap.closest('a, button, [role="button"], [aria-disabled="true"]') && storyVisible(tap));
        return { frame, header, taps: next?.parentElement, next };
      }
    }
  }

  function advanceStory(win, { next, taps }) {
    if (!taps) return next.click();
    // Mobile Safari's Story viewer listens for a touch on the forward half.
    const rect = next.getBoundingClientRect();
    const touch = { bubbles: true, cancelable: true, pointerType: 'touch', pointerId: 1,
      isPrimary: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    next.dispatchEvent(new win.PointerEvent('pointerdown', { ...touch, buttons: 1 }));
    next.dispatchEvent(new win.PointerEvent('pointerup', touch));
  }

  function hideStoryAd({ frame, header, taps, next }) {
    frame.setAttribute('data-jf-story-ad', next ? 'skipping' : 'hidden');
    taps?.setAttribute('data-jf-story-control', '');
    // Keep Instagram's progress strip, including on mobile where it has no role.
    const progress = header.previousElementSibling;
    if (progress?.matches('div, [role="progressbar"]') && !progress.querySelector('a, img, video, button') &&
        !progress.textContent.trim() && progress.getBoundingClientRect().height <= 4) {
      progress.setAttribute('data-jf-story-control', '');
    }
    for (const icon of frame.querySelectorAll('[aria-label]')) {
      if (!['Play', 'Pause', 'Previous', 'Next', 'Close', 'Menu', 'More options'].includes(icon.getAttribute('aria-label'))) continue;
      const control = icon.closest('button, [role="button"]');
      if (control && !control.closest('a')) control.setAttribute('data-jf-story-control', '');
    }
  }

  function hideSuggestions(doc, origin, { following, profilePage }) {
    if (following) {
      for (const article of doc.querySelectorAll('main article')) {
        const headers = [...article.querySelectorAll('header')];
        // Instagram also uses divs for metadata. The first ancestor shared by
        // the options menu and author links stays above media and captions.
        for (const menu of article.querySelectorAll('[aria-label="More options"]')) {
          let header = menu.parentElement;
          while (header && header !== article && !header.querySelector('a[href]')) header = header.parentElement;
          if (header && header !== article && !header.querySelector('video, [aria-label="Like"], [aria-label="Comment"]')) headers.push(header);
        }
        if (headers.some(header => [...header.querySelectorAll('span, div, a')]
          .some(marker => ['Suggested for you', 'Sponsored', 'Paid partnership'].includes(marker.textContent.trim())))) {
          hide(article);
          for (const video of article.querySelectorAll('video')) if (!video.paused) video.pause();
        }
      }
      for (const link of doc.querySelectorAll(`main a[href="/explore/people/"], main a[href="${origin}/explore/people/"]`)) {
        if (link.closest('article')) continue;
        let sidebar = link.parentElement;
        while (sidebar && !sidebar.matches('main') &&
          !sidebar.querySelector('article, input, nav, [role="search"], [role="tablist"], a[href*="/p/"], a[href*="/reel/"]')) {
          if (sidebar.querySelector('button, [role="button"]')) {
            hide(sidebar);
            break;
          }
          sidebar = sidebar.parentElement;
        }
      }
    }
    for (const marker of following || profilePage ? [] : doc.querySelectorAll('main h4')) {
      if (!['Suggested for you', 'Suggested posts', 'Suggested reels', 'Discover people', 'Sponsored'].includes(marker.textContent.trim())) continue;
      const article = marker.closest('article');
      if (article && !marker.closest('header')) continue;
      let branch = article || marker.closest('aside') || marker;
      if (!article) {
        while (branch.parentElement && !branch.parentElement.matches('main, header') && !branch.parentElement.querySelector('article, input, nav, [role="search"], [role="tablist"], a[href*="/p/"], a[href*="/reel/"]')) branch = branch.parentElement;
      }
      hide(branch);
    }
  }

  function rememberAllowedPosts(doc, origin, allowedPosts) {
    for (const link of doc.querySelectorAll('main a[href]')) {
      if (link.closest('[data-jf-hidden]')) continue;
      const id = postId(link.pathname);
      if (link.origin === origin && id) allowedPosts.add(id);
    }
  }

  function rewriteHomeLinks(doc, url, homePath) {
    for (const link of doc.querySelectorAll('a[href]')) {
      const href = link.getAttribute('href');
      if (href.includes('#')) continue;
      let target;
      try { target = new URL(href, url); } catch { continue; }
      if (target.origin === url.origin && target.pathname === '/' && target.searchParams.get('variant') !== 'following') {
        link.setAttribute('href', url.origin + homePath);
      }
    }
  }

  function start(win, navigate = href => win.location.replace(href)) {
    const doc = win.document;
    // Closing the native viewer can drop the fragment. Remember how this document opened.
    const storiesTab = win.location.href === win.location.origin + storiesPath;
    const allowedPosts = new Set();
    const mutedStoryMedia = new Set();
    let hiddenAdFrame;
    let skippedAd = false;
    let redirectFrom;
    let searchFocused = false;
    const api = globalThis.browser?.storage;
    let settings = globalThis.JFSettings.normalize();
    let ready = !api;

    function muteStoryMedia(media) {
      if (media.muted || !hiddenAdFrame?.contains(media)) return;
      mutedStoryMedia.add(media);
      media.muted = true;
    }

    function updateStoryAd(enabled) {
      if (!enabled && !hiddenAdFrame) return;
      // Recheck the native visibility of the label even if Instagram reuses the frame.
      if (hiddenAdFrame) {
        hiddenAdFrame.removeAttribute('data-jf-story-ad');
        for (const node of hiddenAdFrame.querySelectorAll('[data-jf-story-control]')) node.removeAttribute('data-jf-story-control');
      }
      const ad = enabled && storyAd(doc);
      if (ad?.frame !== hiddenAdFrame) skippedAd = false;
      hiddenAdFrame = ad?.frame;
      if (ad) {
        hideStoryAd(ad);
        for (const media of ad.frame.querySelectorAll('video, audio')) muteStoryMedia(media);
        if (!skippedAd && ad.next) {
          skippedAd = true;
          advanceStory(win, ad);
        }
      }
      for (const media of mutedStoryMedia) {
        if (hiddenAdFrame?.contains(media)) continue;
        mutedStoryMedia.delete(media);
        media.muted = false;
      }
    }

    function sync() {
      if (!doc.documentElement || (!ready && !storiesTab)) return;
      const url = new URL(win.location.href);
      const storiesEnabled = settings.showStoriesTab && !settings.hideStories;
      // Conceal Home from the first paint, even while local preferences load.
      const onGrid = storiesTab && (!ready || storiesEnabled) && url.pathname === '/' &&
        (!url.search || url.search === '?variant=home');
      if (onGrid) doc.documentElement.dataset.jfRoute = 'stories-only';
      if (!ready) return;
      doc.documentElement.setAttribute('data-jf-ready', '');
      for (const node of doc.querySelectorAll('[data-jf-hidden]')) node.removeAttribute('data-jf-hidden');
      if (storiesTab) updateStoriesPage(doc, onGrid);
      if (onGrid) {
        updateStoryAd(false);
        updateEntryPoints(doc, url.origin, { ...settings, storiesEnabled, reelsAllowed: true });
        rewriteHomeLinks(doc, url, '/?variant=following');
        return;
      }
      for (const article of doc.querySelectorAll('article')) markStandaloneVideo(article);
      const route = classify(url, settings, allowedPosts, doc);
      doc.documentElement.toggleAttribute('data-jf-reels', route.reelsAllowed);
      doc.documentElement.dataset.jfRoute = route.name;
      // Story playback is native; elsewhere a standalone video is the Reels feed in disguise.
      doc.documentElement.toggleAttribute('data-jf-hide-standalone-videos', !route.reelsAllowed && route.name !== 'stories');
      if (route.blocked && redirectFrom !== url.href) {
        redirectFrom = url.href;
        navigate(`${url.origin}/?variant=following`);
      }
      if (!route.blocked) redirectFrom = undefined;
      updateWordmark(doc, route.following);
      if (!route.searchPage) searchFocused = false;
      if (route.searchPage) {
        const input = doc.querySelector('main input[aria-label="Search input"]');
        if (input && !searchFocused) {
          searchFocused = true;
          input.focus();
        }
        hideExplorePosts(doc);
      }
      if (settings.hideSuggestions && route.name !== 'stories') hideSuggestions(doc, url.origin, route);
      updateStoryAd(settings.hideSuggestions && route.name === 'stories');
      // After hiding: a suggested post must not authorize opening its Reel.
      if (route.following || route.profilePage) rememberAllowedPosts(doc, url.origin, allowedPosts);
      updateEntryPoints(doc, url.origin, { ...settings, storiesEnabled, reelsAllowed: route.reelsAllowed, searchPage: route.searchPage,
        hideSimilar: settings.hideSuggestions && !route.following && !route.profilePage });
      const inViewer = storiesTab && storiesEnabled && route.name === 'stories';
      rewriteHomeLinks(doc, url, inViewer ? storiesPath : '/?variant=following');
    }
    // Instagram changes history without a full page load. The timer only checks the URL.
    let lastHref = win.location.href;
    win.setInterval(() => {
      if (win.location.href !== lastHref) {
        lastHref = win.location.href;
        sync();
      }
    }, 500);
    doc.addEventListener('volumechange', event => muteStoryMedia(event.target), true);
    doc.addEventListener('play', event => {
      if (doc.documentElement.dataset.jfRoute === 'stories-only') return event.target.pause();
      if (!ready) return;
      muteStoryMedia(event.target);
      if (event.target.closest('[data-jf-hidden]') ||
        (doc.documentElement.hasAttribute('data-jf-hide-standalone-videos') &&
          event.target.matches('video') && markStandaloneVideo(event.target.closest('article')))) event.target.pause();
    }, true);
    doc.addEventListener('click', event => {
      if (!ready) return;
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target.closest?.('a[href]');
      if (!link || link.getAttribute('href').includes('#')) return;
      let target;
      try { target = new URL(link.href); } catch { return; }
      if (target.origin === win.location.origin && target.pathname === '/') {
        event.preventDefault();
        event.stopImmediatePropagation();
        navigate(`${win.location.origin}/?variant=following`);
      }
    }, true);
    win.addEventListener('popstate', sync);
    win.addEventListener('load', sync);
    if (api) {
      globalThis.JFSettings.watch(api, next => {
        settings = next;
        ready = true;
        sync();
      }).catch(error => console.error('Just Following: could not load preferences', error));
    }
    sync();
    const observer = new win.MutationObserver(sync);
    observer.observe(doc, { childList: true, subtree: true, characterData: true,
      attributes: true, attributeFilter: ['aria-label', 'href', 'data-pagelet', 'aria-disabled', 'disabled', 'aria-hidden', 'hidden'] });
  }

  if (typeof module === 'object' && module.exports) module.exports = { start };
  else start(window);
})();
