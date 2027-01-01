import { test, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { JSDOM, VirtualConsole } from 'jsdom';

const openPages = new Set();
const pageErrors = [];
afterEach(() => {
  for (const win of openPages) win.close();
  openPages.clear();
  assert.deepEqual(pageErrors.splice(0), [], 'Browser fixtures should not emit hidden errors');
});

const sourcePath = new URL('../extension/content.js', import.meta.url);
const cssPath = new URL('../extension/content.css', import.meta.url);
function page(html = '', path = '/?variant=following', storage, isolated = false) {
  const errors = [];
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => { errors.push(error); pageErrors.push(error.message); });
  const dom = new JSDOM(html, { url: `https://www.instagram.com${path}`, runScripts: 'outside-only', virtualConsole });
  openPages.add(dom.window);
  const redirects = [];
  let changeListener;
  if (storage) dom.window.browser = { storage: {
    local: { get: async () => storage },
    onChanged: { addListener: listener => { changeListener = listener; } }
  } };
  dom.window.eval(readFileSync(new URL('../extension/settings.js', import.meta.url), 'utf8'));
  if (existsSync(cssPath)) {
    const style = dom.window.document.createElement('style');
    style.textContent = readFileSync(cssPath, 'utf8');
    dom.window.document.head.append(style);
  }
  if (existsSync(sourcePath)) {
    dom.window.module = { exports: {} };
    dom.window.eval(readFileSync(sourcePath, 'utf8'));
    const target = isolated ? new Proxy(dom.window, {
      get: (win, key) => ['JFSettings', 'browser'].includes(key) ? undefined
        : ['addEventListener', 'setInterval'].includes(key) ? win[key].bind(win) : Reflect.get(win, key)
    }) : dom.window;
    dom.window.module.exports.start(target, href => redirects.push(href));
  }
  return { dom, window: dom.window, document: dom.window.document, redirects, errors, change: changes => changeListener(changes, "local") };
}

// Real DOM and events. Only the full-page navigation boundary is replaced in jsdom.
test('opening Home replaces the recommended feed with native Following', () => {
  const p = page('<main><article>Recommended post</article></main>', '/');
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('the Stories URL follows the usual Home redirect until the switch is enabled', () => {
  const p = page('<main>Home</main>', '/#jf-stories');
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
});

test('Stories has a stable heading and loading announcement until the native buttons arrive', async () => {
  const p = page('<main><div data-pagelet="story_tray"><div role="progressbar"></div></div></main>', '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  const heading = p.document.querySelector('h1');
  assert.equal(heading?.textContent, 'Stories');
  assert.equal(p.window.getComputedStyle(heading).visibility, 'visible');
  assert.equal(p.document.querySelector('[role="status"]')?.textContent, 'Loading Stories…');
  const story = p.document.createElement('button');
  story.setAttribute('aria-label', 'Story by friend');
  p.document.querySelector('[data-pagelet]').replaceChildren(story);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.document.querySelector('h1'), heading);
  assert.equal(p.document.querySelector('[role="status"]'), null);
  assert.equal(p.window.getComputedStyle(story).visibility, 'visible');
  p.window.history.pushState({}, '', '/stories/friend/123/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(heading.isConnected, false);
  assert.equal(story.closest('[data-jf-rail]'), null);
});

test('the Stories tab keeps only the native Home rail and its paging controls', async () => {
  const p = page(`<nav>Home</nav><main><header>Instagram</header><div role="presentation">
    <div><ul><li><div role="button" aria-label="Story by friend, not seen">Friend</div></li></ul></div>
    <button>Next</button></div>
    <article style="visibility:visible"><a href="/stories/author/1/">Post author</a>Post</article></main>
    <aside>Suggestions</aside><footer>Messages</footer>`, '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.redirects, []);
  for (const node of p.document.querySelectorAll('[role="button"], button')) {
    assert.equal(p.window.getComputedStyle(node).visibility, 'visible', node.textContent);
  }
  for (const node of p.document.querySelectorAll('nav, header, article, article a, aside, footer')) {
    assert.equal(p.window.getComputedStyle(node).visibility, 'hidden', node.textContent);
  }
});

test('the Stories tab keeps paging arrows outside the list when Instagram mounts the tray late', async () => {
  const p = page('<main><article>Feed</article></main>', '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  p.document.querySelector('main').insertAdjacentHTML('afterbegin', `<div data-pagelet="story_tray">
    <div><div role="presentation"><ul><li><div role="button" aria-label="Story by friend"></div></li></ul></div>
    <button aria-label="Next"></button></div></div>`);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('button[aria-label="Next"]')).visibility, 'visible');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('ul')).display, 'grid', 'an unfamiliar tray retains native paging');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
});

test('the Stories grid reflows native items while preserving the carousel spacer and viewer styles', async () => {
  const p = page(`<main><div data-pagelet="story_tray"><div id="carousel"><div role="presentation"><div>
    <ul><li style="transform:translateX(2079px);width:1px">&nbsp;</li>
      <li style="transform:translateX(0px)"><div role="button" aria-label="Story by friend"></div></li>
      <li style="transform:translateX(104px)"><div role="button" aria-label="Story by another"></div></li>
    </ul></div></div><button aria-label="Next"></button></div></div><article><ul><li>Post</li></ul></article></main>`,
    '/#jf-stories', { showStoriesTab: true });
  const list = p.document.querySelector('ul');
  // jsdom has no layout engine. Instagram's sizing item spans all 20 slots.
  Object.defineProperty(list, 'scrollWidth', { value: 2080 });
  const carousel = p.document.getElementById('carousel');
  const tile = list.lastElementChild;
  const story = tile.firstElementChild;
  const style = node => p.window.getComputedStyle(node);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style(list).display, 'grid');
  assert.equal(style(list).overflowY, 'auto');
  assert.equal(carousel.style.getPropertyValue('--jf-tray-width'), '2080px');
  assert.equal(style(tile).transform, 'none');
  assert.equal(style(list.firstElementChild).transform, 'translateX(2079px)');
  assert.equal(style(list.firstElementChild).display, 'none', 'the sizing item must not take a grid cell');
  assert.notEqual(style(p.document.querySelector('article ul')).display, 'grid');
  assert.equal(tile.firstElementChild, story);
  p.window.history.pushState({}, '', '/stories/person/123/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(style(tile).transform, 'translateX(104px)');
  assert.notEqual(style(list).display, 'grid');
  assert.equal(carousel.style.getPropertyValue('--jf-tray-width'), '');
  assert.notEqual(style(list.firstElementChild).display, 'none');
});

test('the mobile Stories grid lets Instagram mount the padded row and keeps Your story intact', async () => {
  const p = page(`<main><div data-pagelet="story_tray"><div id="scroller">
    <div style="display:flex; flex-direction:row; padding-left:0px; padding-right:800px">
      <div role="button">Your story</div><div role="button" aria-label="Story by friend"></div>
    </div></div></div></main>`, '/#jf-stories', { showStoriesTab: true });
  const scroller = p.document.getElementById('scroller');
  const row = scroller.firstElementChild;
  const own = row.firstElementChild;
  const root = p.document.documentElement;
  root.style.setProperty('--ig-primary-background', '12, 16, 20');
  Object.defineProperty(scroller, 'scrollWidth', { value: 1834 });
  let updates = 0;
  scroller.addEventListener('scroll', () => {
    updates++;
    if (updates !== 1) return;
    row.style.paddingRight = '0px';
    row.insertAdjacentHTML('beforeend', '<div role="button" aria-label="Story by another"></div>');
  });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(row).display, 'grid');
  // jsdom leaves the custom property unresolved. Safari resolves the native tray color.
  assert.match(p.window.getComputedStyle(root).backgroundColor, /--ig-primary-background|rgb\(12, 16, 20\)/);
  assert.equal(scroller.style.getPropertyValue('--jf-tray-width'), '1834px');
  assert.equal(updates, 1);
  assert.equal(row.children.length, 3);
  assert.equal(row.firstElementChild, own);
  assert.notEqual(p.window.getComputedStyle(own).display, 'none');
  p.window.history.pushState({}, '', '/stories/friend/123/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(p.window.getComputedStyle(row).display, 'flex');
  assert.equal(p.window.getComputedStyle(root).backgroundColor, 'rgba(0, 0, 0, 0)');
  assert.equal(scroller.style.getPropertyValue('--jf-tray-width'), '');
});

test('Safari Story rows fit wrapped usernames without changing the native avatar or viewer', async () => {
  const p = page(`<style>
      .name { max-width: 66px; }
      .handle { white-space: nowrap; text-overflow: ellipsis; overflow: hidden; }
    </style>
    <main><div data-pagelet="story_tray"><div id="scroller">
      <div style="flex-direction:row;padding-left:0px;padding-right:800px">
        <div role="button" aria-label="Story by friend"><div><span><img width="74"></span></div>
          <div class="name"><span><span class="handle">a_long_story_handle</span></span></div>
        </div>
      </div>
    </div></div></main>`, '/#jf-stories', { showStoriesTab: true });
  const scroller = p.document.getElementById('scroller');
  Object.defineProperty(scroller, 'scrollWidth', { value: 1834 });
  const style = selector => p.window.getComputedStyle(p.document.querySelector(selector));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style('#scroller > div').gridAutoRows, 'max-content');
  assert.equal(style('.name').maxWidth, '100%');
  assert.equal(style('.handle').whiteSpace, 'normal');
  assert.equal(style('.handle').overflowWrap, 'anywhere');
  assert.equal(style('.handle').overflow, 'visible');
  assert.notEqual(style('.handle').textOverflow, 'ellipsis');
  assert.equal(p.document.querySelector('img').width, 74);
  p.window.history.pushState({}, '', '/stories/friend/123/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(style('.name').maxWidth, '66px');
  assert.equal(style('.handle').whiteSpace, 'nowrap');
  assert.equal(style('.handle').textOverflow, 'ellipsis');
});

test('the Stories tab restores native sizing if Instagram replaces the grid with a different layout', async () => {
  const p = page(`<main><div data-pagelet="story_tray"><div id="carousel"><div role="presentation">
    <ul><li style="width:1px; transform:translateX(935px)"></li>
      <li><div role="button" aria-label="Historia de alguien"></div></li></ul>
    </div></div></div></main>`, '/#jf-stories', { showStoriesTab: true });
  const list = p.document.querySelector('ul');
  Object.defineProperty(list, 'scrollWidth', { value: 936 });
  const carousel = p.document.getElementById('carousel');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(list).display, 'grid');
  list.outerHTML = '<ul><li><button>Story</button></li></ul>';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(carousel.style.getPropertyValue('--jf-tray-width'), '');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('ul')).display, 'grid');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('button')).visibility, 'visible');
});

test('the grid remeasures a growing tray without changing or replacing the Story buttons', async () => {
  const p = page(`<main><div data-pagelet="story_tray"><div role="presentation">
    <ul><li style="width:1px; transform:translateX(935px)"></li>
      <li><div role="button" aria-label="Story by friend"></div></li></ul>
    </div></div></main>`, '/#jf-stories', { showStoriesTab: true });
  const list = p.document.querySelector('ul');
  const tray = p.document.querySelector('[data-pagelet]');
  const story = list.querySelector('[role="button"]');
  Object.defineProperty(list, 'scrollWidth', { value: 936, writable: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(tray).position, 'fixed');
  list.firstElementChild.style.transform = 'translateX(1663px)';
  list.scrollWidth = 1664;
  list.insertAdjacentHTML('beforeend', '<li><div role="button" aria-label="Story by another"></div></li>');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(tray.style.getPropertyValue('--jf-tray-width'), '1664px');
  assert.equal(list.querySelector('[role="button"]'), story);
});

test('an empty Stories tab explains the missing rail until Instagram supplies Stories', async () => {
  const p = page('<main><div data-pagelet="story_tray"></div><article>Feed</article></main>', '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  const status = p.document.querySelector('[role="status"]');
  assert.equal(status?.textContent, 'No Stories available.');
  assert.equal(p.window.getComputedStyle(status).visibility, 'visible');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
  p.document.querySelector('[data-pagelet]').innerHTML = '<a href="/stories/person/123/">Story</a>';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(status.isConnected, false);
  assert.equal(p.window.getComputedStyle(p.document.querySelector('a')).visibility, 'visible');
});

test('a Story viewer close link leads back to the Stories tab instead of Following', async () => {
  const p = page('<main></main>', '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  p.window.history.pushState({}, '', '/stories/person/123/');
  p.document.querySelector('main').innerHTML = '<a href="/">Close</a>';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.document.querySelector('a').href, 'https://www.instagram.com/#jf-stories');
});

test('the Stories tab conceals Home during settings load and never plays hidden feed media', async () => {
  let finish;
  const p = page('<main><article><video></video></article></main>', '/#jf-stories',
    new Promise(resolve => { finish = resolve; }));
  const video = p.document.querySelector('video');
  let pauses = 0;
  video.pause = () => { pauses++; };
  assert.equal(p.window.getComputedStyle(video).visibility, 'hidden');
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 1);
  finish({ blockReels: false, hideSuggestions: false, showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 2);
  assert.equal(p.window.getComputedStyle(video).visibility, 'hidden');
  p.change({ hideStories: { newValue: true } });
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
});

test('the Stories tab lets Instagram play a Story and returns to the rail if closing drops the fragment', async () => {
  const p = page('<main><div aria-label="Stories"><button>Next</button></div><article>Feed</article></main>', '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  p.window.history.pushState({}, '', '/stories/person/123/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  const video = p.document.createElement('video');
  let pauses = 0;
  video.pause = () => { pauses++; };
  p.document.querySelector('article').append(video);
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 0);
  assert.equal(p.window.getComputedStyle(video).visibility, 'visible');
  video.remove();
  p.window.history.replaceState({}, '', '/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, []);
  assert.equal(p.window.getComputedStyle(p.document.querySelector('button')).visibility, 'visible');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
});

test('Following is marked as the safe feed without redirecting', () => {
  const p = page('<main><article>A followed photo</article></main>');
  assert.equal(p.document.documentElement.dataset.jfRoute, 'following');
  assert.deepEqual(p.redirects, []);
  p.window.close();
});

for (const path of ['/reels/', '/reel/ABC/', '/explore/people/', '/explore/tags/photography/', '/explore/locations/12/', '/?variant=favorites', '/?variant=following&variant=home']) {
  test(`distraction route ${path} returns to Following with its content concealed`, () => {
    const p = page('<main><header><h2>person</h2><button>Follow</button></header>Distraction</main>', path);
    assert.equal(p.document.documentElement.dataset.jfRoute, 'redirecting');
    assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
    p.window.close();
  });
}

for (const path of ['/stories/person/123/', '/stories/highlights/123/']) {
  test(`Story viewer ${path} keeps native visibility and video playback`, () => {
    const p = page('<main><article><video></video></article></main>', path);
    assert.deepEqual(p.redirects, []);
    assert.notEqual(p.window.getComputedStyle(p.document.querySelector('main')).visibility, 'hidden');
    assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
    let pauses = 0;
    const video = p.document.querySelector('video');
    video.pause = () => { pauses += 1; };
    video.dispatchEvent(new p.window.Event('play'));
    assert.equal(pauses, 0);
    p.window.close();
  });
}

test('a sponsored Story is hidden and muted before advancing once, without touching the feed', async () => {
  const p = page(`<main><article><header><span>Ad</span><button aria-label="Pause"></button></header>
    <video id="feed"></video></article></main>
    <section><header><a href="/brand/">Brand</a><span>1h</span>
      <div role="button"><svg aria-label="Pause"></svg></div></header>
      <video id="story"></video><a id="shop" href="/shop/">Learn more</a>
      <button aria-label="Next"></button><button aria-label="Close"></button>
    </section>`, '/stories/friend/123/', {});
  const { document, window } = p;
  const style = selector => window.getComputedStyle(document.querySelector(selector));
  const story = document.getElementById('story');
  const interactions = [];
  document.addEventListener('click', event => interactions.push({
    button: event.target.getAttribute('aria-label'), hidden: style('#story').visibility, muted: story.muted
  }));
  story.pause = () => interactions.push('pause');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style('#story').visibility, 'visible');
  document.querySelector('section header span').textContent = 'Sponsored';
  await new Promise(resolve => setTimeout(resolve, 0));
  for (const selector of ['#story', '#shop', 'section header a']) {
    assert.equal(style(selector).visibility, 'hidden', selector);
  }
  for (const selector of ['#feed', '[aria-label="Next"]', 'section [aria-label="Pause"]', '[aria-label="Close"]']) {
    assert.equal(style(selector).visibility, 'visible', selector);
  }
  assert.equal(story.muted, true);
  assert.equal(document.getElementById('feed').muted, false);
  assert.notEqual(style('section').display, 'none');
  story.dispatchEvent(new window.Event('play'));
  document.querySelector('section').append(document.createElement('div'));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(interactions, [{ button: 'Next', hidden: 'hidden', muted: true }]);
  assert.deepEqual(p.redirects, []);
});

test('only the active, enabled Story control advances an ad, including when Instagram reuses the viewer', async () => {
  const p = page(`<button aria-label="Next" id="feed"></button>
    <section><header><span>Ad</span><button aria-label="Play"></button></header>
      <a href="/shop/"><span role="button" aria-label="Next" id="shop"></span></a>
      <button hidden aria-label="Next" id="preview"></button>
      <div role="button" id="forward" aria-disabled="true"><svg aria-label="Next"></svg></div>
    </section>`, '/stories/friend/2/', {});
  const { document } = p;
  const clicks = [];
  document.addEventListener('click', event => { event.preventDefault(); clicks.push(event.target.id); });
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));
  await settle();
  const control = document.querySelector('header button');
  control.setAttribute('aria-label', 'Pause');
  await settle();
  assert.deepEqual(clicks, []);
  document.getElementById('forward').removeAttribute('aria-disabled');
  await settle();
  assert.deepEqual(clicks, ['forward']);
  const label = document.querySelector('header span');
  label.textContent = '1h';
  await settle();
  control.setAttribute('aria-label', 'Play');
  label.textContent = 'Sponsored';
  await settle();
  assert.deepEqual(clicks, ['forward']);
  control.setAttribute('aria-label', 'Pause');
  await settle();
  assert.deepEqual(clicks, ['forward', 'forward']);
});

test('the ad switch hides a paused Story without resuming it and restores the original audio state', async () => {
  const p = page(`<section><div><div><a href="/example/">Author</a><div><span>Sponsored</span></div></div>
    <div><button aria-label="Play"></button><button aria-label="More options"></button></div></div>
    <video></video><audio></audio></section>`, '/stories/example/42/', { hideSuggestions: false });
  const { document, window } = p;
  const video = document.querySelector('video');
  const audio = document.querySelector('audio');
  audio.muted = true;
  let plays = 0;
  document.querySelector('button').onclick = () => plays++;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(window.getComputedStyle(video).visibility, 'visible');
  p.change({ hideSuggestions: { newValue: true } });
  assert.equal(window.getComputedStyle(video).visibility, 'hidden');
  assert.equal(window.getComputedStyle(document.querySelector('button')).visibility, 'visible');
  assert.equal(video.muted, true);
  p.change({ hideSuggestions: { newValue: false } });
  assert.equal(window.getComputedStyle(video).visibility, 'visible');
  assert.equal(video.muted, false);
  assert.equal(audio.muted, true);
  assert.equal(plays, 0);
});

test('desktop Stories hide sponsored previews on both sides without advancing the active Story', async () => {
  const preview = (id, author, label) => `<div><a id="${id}" role="link" href="/stories/${id}/123/">
    <img><div></div><div><div><img></div><div><span>${author}</span></div>
      <span><div><div><span>${label}</span></div></div></span></div>
    </a></div>`;
  const p = page(`<section>
    ${preview('previous', 'Brand', 'Ad')}
    <div><header><a href="/friend/">Friend</a><button aria-label="Pause"></button></header>
      <video></video><button aria-label="Next"></button></div>
    ${preview('next', 'Another brand', 'Sponsored')}
    ${preview('friend', 'Sponsored', '1h')}
    ${preview('other', 'Ad', '2h')}
  </section>`, '/stories/friend/123/', {});
  const { document, window } = p;
  const style = selector => window.getComputedStyle(document.querySelector(selector));
  let clicks = 0;
  document.addEventListener('click', () => clicks++);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style('#previous').display, 'none');
  assert.equal(style('#next').display, 'none');
  for (const selector of ['#friend', '#other', 'video', '[aria-label="Next"]']) {
    assert.notEqual(style(selector).display, 'none');
    assert.equal(style(selector).visibility, 'visible');
  }
  assert.equal(document.querySelector('video').muted, false);
  assert.equal(clicks, 0);
  p.change({ hideSuggestions: { newValue: false } });
  assert.notEqual(style('#previous').display, 'none');
  assert.notEqual(style('#next').display, 'none');
});

test('previews, captions and the author name never hide an ordinary Story', async () => {
  const p = page(`<section aria-hidden="true"><header><span>Sponsored</span><button aria-label="Pause"></button></header>
      <button aria-label="Next"></button></section>
    <section><header><a href="/sponsored/"><span>Sponsored</span></a><span>1h</span>
      <button aria-label="Pause"></button></header>
      <h4>Sponsored</h4><video></video><button aria-label="Next"></button></section>`, '/stories/friend/2/', {});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.document.querySelector('[data-jf-story-ad]'), null);
  assert.equal(p.window.getComputedStyle(p.document.querySelector('h4')).visibility, 'visible');
  assert.equal(p.document.querySelector('video').muted, false);
});

test('a reused Story returns to normal when its Ad label changes, even without a Next control', async () => {
  const p = page(`<section><header><span>1h</span><button aria-label="Pause"></button></header>
    <video></video></section>`, '/stories/example/123/');
  const label = p.document.querySelector('span');
  const video = p.document.querySelector('video');
  for (const [text, hidden] of [['Ad', true], ['Paid partnership with a friend', false], ['Adventures', false], ['Ad', true]]) {
    label.firstChild.data = text;
    await new Promise(resolve => setTimeout(resolve, 0));
    assert.equal(p.window.getComputedStyle(video).visibility, hidden ? 'hidden' : 'visible', text);
    assert.equal(video.muted, hidden, text);
  }
  p.window.history.pushState({}, '', '/?variant=following');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(video.muted, false);
  assert.equal(p.window.getComputedStyle(video).visibility, 'visible');
});

test('removing the ad cleans up its frame, and a link above the header is never treated as progress', async () => {
  const p = page(`<section><a href="/shop/">Visit site</a>
    <header><span>Ad</span><button aria-label="Pause"></button></header><video></video></section>`,
    '/stories/example/42/');
  const frame = p.document.querySelector('section');
  const video = frame.querySelector('video');
  assert.equal(p.window.getComputedStyle(frame.querySelector('a')).visibility, 'hidden');
  assert.equal(video.muted, true);
  frame.remove();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(frame.hasAttribute('data-jf-story-ad'), false);
  assert.equal(frame.querySelector('[data-jf-story-control]'), null);
  assert.equal(video.muted, false);
});

test('the ad placeholder is reserved for a missing or unsafe forward control', async () => {
  const p = page(`<div><div><a href="/brand/">Brand</a><span>Ad</span>
      <button aria-label="Menu"></button><button aria-label="Close"></button></div>
    <a href="/shop/"><div role="presentation"><div></div><div></div></div></a>
    <div role="presentation" hidden><div></div><div id="forward"></div></div>
    <img>
  </div>`, '/stories/friend/123/', {});
  const { document } = p;
  const taps = [];
  document.addEventListener('pointerup', event => taps.push(event.target.id));
  const placeholder = [...document.styleSheets[0].cssRules].find(rule => rule.style?.content?.includes('Ad hidden'));
  const showing = () => !!document.querySelector(placeholder.selectorText.replace('::after', ''));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(taps, []);
  assert.equal(showing(), true);
  document.getElementById('forward').parentElement.hidden = false;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(taps, ['forward']);
  assert.equal(showing(), false);
  assert.equal(p.window.getComputedStyle(document.querySelector('img')).visibility, 'hidden');
});

test('a mobile ad is hidden and gets one forward tap while Close remains usable', async () => {
  const p = page(`<div><div id="header">
    <div><a href="/brand/"><span>Ad</span></a><div><span id="badge">1h</span></div></div>
    <div role="button"><svg aria-label="Menu"></svg></div>
    <div role="button"><svg aria-label="Close"></svg></div>
    </div>
    <div role="presentation"><div></div><div id="forward"></div></div>
    <a href="/shop/" id="shop">Sponsored</a><img id="creative">
  </div>`, '/stories/example/42/', { hideSuggestions: true });
  const { document, window } = p;
  const events = [];
  for (const type of ['pointerdown', 'pointerup', 'click']) {
    document.addEventListener(type, event => events.push([event.type, event.target.id, event.pointerType]));
  }
  const style = selector => window.getComputedStyle(document.querySelector(selector));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style('#creative').visibility, 'visible');
  document.getElementById('badge').textContent = 'Ad';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(style('#creative').visibility, 'hidden');
  assert.equal(style('#shop').visibility, 'hidden');
  assert.equal(style('#forward').visibility, 'visible');
  assert.equal(style('[aria-label="Close"]').visibility, 'visible');
  const late = document.createElement('video');
  document.getElementById('creative').replaceWith(late);
  late.dispatchEvent(new window.Event('play'));
  assert.equal(late.muted, true);
  late.muted = false;
  late.dispatchEvent(new window.Event('volumechange'));
  assert.equal(late.muted, true);
  document.getElementById('badge').textContent = '1h';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(late.muted, false);
  assert.equal(style('video').visibility, 'visible');
  assert.deepEqual(events, [['pointerdown', 'forward', 'touch'], ['pointerup', 'forward', 'touch']]);
});

test('a hidden Story video cannot play while its redirect is pending', async () => {
  const p = page('<main><article><video></video></article></main>', '/stories/friend/123/', { hideStories: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
  let pauses = 0;
  const video = p.document.querySelector('video');
  video.pause = () => { pauses += 1; };
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 1);
});

test('the outgoing recommended feed is invisible while Following loads', () => {
  const p = page('<main><article>Recommended</article></main>', '/');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('main')).visibility, 'hidden');
  p.window.close();
});

test('client-side navigation is guarded after Instagram replaces its content', async () => {
  const p = page('<main>Profile</main>', '/person/');
  p.window.history.pushState({}, '', '/reels/');
  p.document.querySelector('main').textContent = 'Reels loaded by React';
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  assert.equal(p.document.documentElement.dataset.jfRoute, 'redirecting');
  p.window.close();
});

test('Back navigation to Home is guarded even without a DOM mutation', () => {
  const p = page('<main>Profile</main>', '/person/');
  p.window.history.replaceState({}, '', '/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('a silent history update cannot leave the recommended feed open', async () => {
  const p = page('<main>Profile</main>', '/person/');
  await new Promise(resolve => setTimeout(resolve, 10));
  p.window.history.pushState({}, '', '/');
  await new Promise(resolve => setTimeout(resolve, 550));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('Reels entry points are hidden while Stories and native interactions remain', () => {
  const p = page(`<nav><a id="reels" href="/reels/"><svg aria-label="Reels"></svg></a>
    <a id="search" href="/explore/"><svg aria-label="Search"></svg></a>
    <a id="dm" href="/direct/inbox/">Messages</a><a id="profile" href="/friend/">Profile</a></nav>
    <main><a id="story" href="/stories/friend/123/">Story</a>
    <a id="absolute-story" href="https://www.instagram.com/stories/friend/123/">Story</a>
    <article id="post"><a href="/p/PHOTO/">Photo</a><button>Like</button></article></main>`);
  assert.equal(p.window.getComputedStyle(p.document.getElementById('reels')).display, 'none');
  for (const id of ['story', 'absolute-story', 'search', 'dm', 'profile', 'post']) assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
  p.window.close();
});

test('mobile navigation collapses the hidden Reels slot and restores it with the preference', async () => {
  for (const href of ['/reels/', 'https://www.instagram.com/reels/']) {
    const p = page(`<div id="navbar" style="display:flex;justify-content:space-evenly">
      <div id="home"><span><div><a href="/">Home</a></div></span></div>
      <div id="search"><span><div><a href="/explore/">Search</a></div></span></div>
      <div id="reels-slot"><span><div><a href="${href}">Reels</a></div></span></div>
      <div id="messages"><span><div><a href="/direct/inbox/">Messages</a></div></span></div>
      <div id="new-post"><span><div><a href="/#">New post</a></div></span></div>
      <div id="profile"><span><div><a href="/friend/">Profile</a></div></span></div>
    </div><main><a id="profile-reels" href="/friend/reels/">Profile Reels</a></main>`, '/?variant=following', {});
    await new Promise(resolve => setTimeout(resolve, 0));
    const slot = p.document.getElementById('reels-slot');
    assert.equal(p.window.getComputedStyle(slot).display, 'none', href);
    for (const id of ['navbar', 'home', 'search', 'messages', 'new-post', 'profile', 'profile-reels']) {
      assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
    }
    p.change({ blockReels: { newValue: false } });
    assert.notEqual(p.window.getComputedStyle(slot).display, 'none');
    assert.notEqual(p.window.getComputedStyle(slot.querySelector('a')).display, 'none');
  }
});

test('Show Stories tab adds one same-tab link to the mobile bar and tracks live settings', async () => {
  const p = page(`<div id="bar">
    <div><span><div><a href="/">Home</a></div></span></div>
    <div><span><div><a href="/explore/">Search</a></div></span></div>
    <div id="reels"><span><div><a href="/reels/">Reels</a></div></span></div>
    <div><span><div><a href="/direct/inbox/">Messages</a></div></span></div>
  </div><main><a href="/reels/">Reels</a></main>`, '/?variant=following', {});
  const links = () => p.document.querySelectorAll('a[aria-label="Stories"]');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(links().length, 0);
  p.change({ showStoriesTab: { newValue: true } });
  const tab = links()[0];
  assert.ok(tab, 'Stories link');
  assert.equal(tab.parentElement.id, 'bar');
  assert.equal(tab.nextElementSibling.id, 'reels');
  assert.equal(tab.href, 'https://www.instagram.com/#jf-stories');
  assert.equal(tab.target, '');
  assert.equal(tab.hasAttribute('aria-current'), false);
  assert.notEqual(p.window.getComputedStyle(tab).display, 'none');
  // Let the browser handle this link. jsdom has no cross-document navigation.
  let handled;
  tab.addEventListener('click', event => {
    handled = event.defaultPrevented;
    event.preventDefault();
  });
  tab.click();
  assert.equal(handled, false);
  assert.deepEqual(p.redirects, []);
  p.change({ blockReels: { newValue: false } });
  assert.equal(links().length, 1);
  assert.equal(links()[0], tab);
  p.change({ hideStories: { newValue: true } });
  assert.equal(links().length, 0);
  p.change({ hideStories: { newValue: false } });
  assert.equal(links().length, 1);
  p.change({ showStoriesTab: { newValue: false } });
  assert.equal(links().length, 0);
});

test('the Stories grid keeps the native mobile bar and Home returns to Following', async () => {
  const p = page(`<div id="bar">
    <div><span><div><a href="/" id="home"><svg aria-label="Home"><path fill="currentColor"/></svg></a></div></span></div>
    <div><span><div><a href="/explore/">Search</a></div></span></div>
    <div id="reels"><span><div><a href="/reels/">Reels</a></div></span></div>
    <div><span><div><a href="/direct/inbox/">Messages</a></div></span></div>
  </div><main><article>Feed</article></main>`, '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  const bar = p.document.getElementById('bar');
  const stories = bar.querySelector('[aria-label="Stories"]');
  assert.equal(stories?.getAttribute('aria-current'), 'page');
  const homeIcon = bar.querySelector('svg path');
  // jsdom serializes SVG paint "none" as transparent black.
  const unfilled = /^(none|rgba\(0, 0, 0, 0\))$/;
  assert.match(p.window.getComputedStyle(homeIcon).fill, unfilled);
  assert.doesNotMatch(p.window.getComputedStyle(homeIcon).stroke, unfilled);
  for (const node of bar.querySelectorAll('a:not([href="/reels/"])')) {
    assert.equal(p.window.getComputedStyle(node).visibility, 'visible', node.href);
  }
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
  const reels = p.document.getElementById('reels');
  assert.equal(p.window.getComputedStyle(reels).display, 'none');
  p.change({ blockReels: { newValue: false } });
  assert.notEqual(p.window.getComputedStyle(reels).display, 'none');
  const home = p.document.getElementById('home');
  assert.equal(home.href, 'https://www.instagram.com/?variant=following');
  home.click();
  assert.deepEqual(p.redirects, [home.href]);
  p.window.history.pushState({}, '', '/explore/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(stories.hasAttribute('aria-current'), false);
  assert.doesNotMatch(p.window.getComputedStyle(homeIcon).fill, unfilled);
  assert.equal(homeIcon.getAttribute('fill'), 'currentColor');
  assert.equal(p.document.querySelector('[data-jf-stories]'), null);
});

test('Stories waits for Instagram to finish loading its navigation before inserting a link', async () => {
  const p = page(`<nav><div><span><div><a href="/reels/">Reels</a></div></span></div>
    <div><span><div><a href="/explore/">Search</a></div></span></div></nav>`, '/?variant=following', { showStoriesTab: true });
  Object.defineProperty(p.document, 'readyState', { value: 'loading', configurable: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.document.querySelector('[data-jf-stories-tab]'), null);
  Object.defineProperty(p.document, 'readyState', { value: 'complete' });
  p.window.dispatchEvent(new p.window.Event('load'));
  assert.equal(p.document.querySelectorAll('[data-jf-stories-tab]').length, 1);
});

test('Stories follows Instagram from the bottom bar to the desktop sidebar without duplication', async () => {
  const slot = (href, label) => `<div><span><div><a href="${href}">${label}</a></div></span></div>`;
  const home = slot('/', 'Home');
  const search = slot('/explore/', 'Search');
  const reels = slot('/reels/', 'Reels');
  const p = page(`<div id="bar">${home}${search}${reels}</div>`, '/?variant=following', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  const mobile = p.document.querySelector('a[aria-label="Stories"]');
  assert.equal(p.window.getComputedStyle(mobile).width, '44px');
  p.document.getElementById('bar').innerHTML = home + reels + slot('/direct/inbox/', 'Messages') + search;
  await new Promise(resolve => setTimeout(resolve, 0));
  const links = p.document.querySelectorAll('a[aria-label="Stories"]');
  assert.equal(links.length, 1);
  assert.equal(links[0].previousElementSibling.textContent, 'Home');
  assert.equal(links[0].nextElementSibling.textContent, 'Reels');
  assert.equal(links[0].target, '');
  // Zen expands the sidebar from 48px to 214px without resizing the viewport.
  const sidebar = p.window.getComputedStyle(links[0]);
  assert.equal(sidebar.width, '100%', 'the label and icon share the full menu row');
  assert.equal(sidebar.containerType, 'inline-size');
  assert.equal(sidebar.fontWeight, '400');
  p.change({ showStoriesTab: { newValue: false } });
  assert.equal(p.document.querySelector('a[aria-label="Stories"]'), null);
});

test('the Stories grid keeps desktop navigation visible without reserving bottom bar space', async () => {
  const p = page(`<div><div><span><div><a href="/">Home</a></div></span></div>
    <div><span><div><a href="/reels/">Reels</a></div></span></div>
    <div><span><div><a href="/explore/">Search</a></div></span></div></div>
    <main><article>Feed</article></main>`, '/#jf-stories', { showStoriesTab: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  const stories = p.document.querySelector('a[aria-label="Stories"]');
  assert.equal(stories?.getAttribute('aria-current'), 'page');
  assert.equal(p.window.getComputedStyle(stories).visibility, 'visible');
  assert.equal(p.window.getComputedStyle(stories).fontWeight, '700');
  assert.equal(p.window.getComputedStyle(p.document.querySelector('a')).visibility, 'visible');
  assert.equal(p.document.documentElement.hasAttribute('data-jf-has-stories-bar'), false);
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
});

test('a link Instagram retargets to a Reel is hidden off Following', async () => {
  const p = page('<main><a id="link" href="/kodak/">Kodak</a></main>', '/explore/search/', {});
  await new Promise(resolve => setTimeout(resolve, 0));
  const link = p.document.getElementById('link');
  assert.notEqual(p.window.getComputedStyle(link).display, 'none');
  link.setAttribute('href', '/reel/ABC/');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(link).display, 'none');
});

test('content.css styles only Just Following’s page attributes and landmarks', () => {
  // content.js translates Instagram's URLs, labels, and layout into data-jf-* attributes.
  const selectors = readFileSync(cssPath, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\{[^}]*\}/g, ',');
  assert.ok(!selectors.includes(':has('), 'Instagram layout is recognized in content.js');
  const foreign = [...selectors.matchAll(/\[[^\]]*\]/g)].map(([attribute]) => attribute)
    .filter(attribute => !attribute.startsWith('[data-jf-') && attribute !== '[role="main"]');
  assert.deepEqual(foreign, []);
});

test('Following keeps Stories, Reel posts, and photo carousels', () => {
  const p = page(`<main><div aria-label="Stories" id="stories"><div role="menu"><button>Friend's story</button></div></div>
    <article id="video"><video></video><a id="reel" href="/friend/reel/ABC/"><svg aria-label="Clip"></svg></a><button>Like</button></article>
    <article id="carousel"><img alt="Photo"><button>Next</button><button>Like</button></article></main>`);
  for (const id of ['video', 'reel']) assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('stories')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('[role="menu"]')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('carousel')).display, 'none');
  p.window.close();
});

for (const path of ['/kodak/', '/kodak/reels/', '/kodak/reposts/', '/kodak/tagged/']) {
  test(`the profile page ${path} hides sidebar Reels and preserves profile content`, () => {
    const p = page(`<nav><a id="reels" href="/reels/">Reels</a>
      <a id="absolute-reels" href="https://www.instagram.com/reels/">Reels</a></nav>
      <main><header><h2>Kodak</h2><button id="similar"><svg aria-label="Similar accounts"></svg></button>
        <div id="similar-div" role="button"><svg aria-label="Similar accounts"></svg></div>
        <section id="suggestions"><h4>Suggested for you</h4><a href="/explore/people/">See all</a><button>Follow</button></section>
        <div role="menu"><a id="highlight" href="/stories/highlights/123/">Highlight</a></div></header>
        <a id="tab" href="/kodak/reels/">Reels</a>
        <a id="post" href="/kodak/reel/ABC/"><img></a></main>`, path);
    assert.deepEqual(p.redirects, []);
    for (const id of ['reels', 'absolute-reels']) {
      assert.equal(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
    }
    for (const id of ['similar', 'similar-div', 'suggestions', 'highlight', 'tab', 'post']) {
      for (let node = p.document.getElementById(id); node && node !== p.document.body; node = node.parentElement) {
        assert.notEqual(p.window.getComputedStyle(node).display, 'none', id);
        assert.notEqual(p.window.getComputedStyle(node).visibility, 'hidden', id);
      }
    }
    assert.equal(p.document.querySelectorAll('main [data-jf-hidden]').length, 0);
    p.window.close();
  });
}

test('profile grids preserve Reel tiles without following the account', () => {
  const p = page(`<nav><a id="global-reels" href="/reels/">Reels</a></nav>
    <main><header><h2>kodakfilm.reto</h2><button>Follow</button></header>
    <div class="grid"><div class="cell"><a id="reel" href="/p/VIDEO/"><img><svg aria-label="Reel"></svg></a></div>
      <div class="cell"><a id="collaboration" href="/haakim_jsn/reel/ABC/"><img><svg aria-label="Clip"></svg></a></div>
      <div class="cell"><a id="photo" href="/kodakfilm.reto/p/PHOTO/"><img alt="Photo"></a></div></div>
    <a id="tab" href="/kodakfilm.reto/reels/">Reels</a></main>`, '/kodakfilm.reto/');
  for (const id of ['reel', 'collaboration', 'photo', 'tab']) {
    for (let node = p.document.getElementById(id); node && node !== p.document.body; node = node.parentElement) {
      assert.notEqual(p.window.getComputedStyle(node).display, 'none', id);
    }
  }
  assert.equal(p.window.getComputedStyle(p.document.getElementById('global-reels')).display, 'none');
  p.window.close();
});

for (const tab of ['tagged', 'reposts']) {
  test(`the profile ${tab} grid preserves Reel tiles`, () => {
    const p = page('<main><a id="reel" href="/another/reel/ABC/"><img><svg aria-label="Clip"></svg></a></main>', `/kodakfilm.reto/${tab}/`);
    assert.deepEqual(p.redirects, []);
    assert.notEqual(p.window.getComputedStyle(p.document.getElementById('reel')).display, 'none');
    p.window.close();
  });
}

for (const path of ['/explore/', '/direct/', '/accounts/', '/reel/', '/reels/', '/stories/']) {
  test(`the app route ${path} does not enable profile Reels`, () => {
    const p = page('<main><a href="/friend/reel/ABC/">Reel</a></main>', path);
    assert.equal(p.document.documentElement.hasAttribute('data-jf-reels'), false);
    p.window.close();
  });
}

test('a followed profile keeps its Reel tiles and profile Reels tab', () => {
  const p = page(`<nav><a id="global-reels" href="/reels/"><svg aria-label="Reels"></svg></a></nav>
    <main><header><h2>friend</h2><button><div>Following</div><svg><title>Down chevron icon</title></svg></button></header>
    <a id="reel" href="/friend/reel/ABC/"><img><svg aria-label="Clip"></svg></a>
    <a id="video" href="/p/VIDEO/"><img><svg aria-label="Reel"></svg></a>
    <a id="tab" href="/friend/reels/">Reels</a></main>`, '/friend/');
  for (const id of ['reel', 'video', 'tab']) assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
  assert.equal(p.window.getComputedStyle(p.document.getElementById('global-reels')).display, 'none');
  p.window.close();
});

test('an unfollowed profile’s Reels tab stays on that account', () => {
  const p = page('<main><header><h2>friend</h2><button>Follow</button></header><a id="reel" href="/friend/reel/ABC/">Reel</a></main>', '/friend/reels/');
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('reel')).display, 'none');
  p.window.close();
});

test('a profile Reels tab remains visible while its header loads', async () => {
  const p = page('<main><a id="reel" href="/friend/reel/ABC/">Reel</a></main>', '/friend/reels/');
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('main')).visibility, 'hidden');
  p.document.querySelector('main').insertAdjacentHTML('afterbegin', '<header><h2>friend</h2><button>Follow</button></header>');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('main')).visibility, 'hidden');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('reel')).display, 'none');
  p.window.close();
});

test('opening a collaboration Reel from an unfollowed profile keeps native playback', () => {
  const p = page('<main><header><h2>kodakfilm.reto</h2><button>Follow</button></header><a href="/haakim_jsn/reel/ABC/">Reel</a></main>', '/kodakfilm.reto/');
  p.window.history.pushState({}, '', '/haakim_jsn/reel/ABC/');
  p.document.querySelector('main').innerHTML = '<article><video></video><button>Like</button></article>';
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
  let pauses = 0;
  const video = p.document.querySelector('video');
  video.pause = () => { pauses += 1; };
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 0);
  p.window.close();
});

test('hidden suggested posts do not authorize a Reel viewer from Following', () => {
  const p = page('<main><article><header><span>Suggested for you</span></header><a href="/stranger/reel/SUGGESTED/">Reel</a></article></main>');
  p.window.history.pushState({}, '', '/stranger/reel/SUGGESTED/');
  p.document.querySelector('main').innerHTML = '<article><video></video></article>';
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('changing follow status keeps the profile’s Reel playback available', async () => {
  const p = page('<main><header><h2>friend</h2><button id="relationship">Following</button></header><a href="/friend/reel/ABC/">Reel</a></main>', '/friend/');
  p.document.getElementById('relationship').textContent = 'Follow';
  await new Promise(resolve => setTimeout(resolve, 10));
  p.window.history.pushState({}, '', '/friend/reel/ABC/');
  p.document.querySelector('main').innerHTML = '<article><video></video></article>';
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, []);
  p.window.close();
});

test('the wordmark does not add children inside Instagram’s React-owned header link', () => {
  const p = page('<h1><a href="/"><div><svg aria-label="Back"><title>Back</title></svg><span>Following</span></div></a></h1>');
  const link = p.document.querySelector('h1 a');
  assert.equal(link.children.length, 1);
  assert.equal(link.firstElementChild.textContent, 'BackFollowing');
});

test('Following shows the Instagram wordmark in its native header link', () => {
  const p = page(`<header><h1><a id="brand" href="/"><div id="native-heading"><span><svg aria-label="Back"><title>Back</title></svg></span><span>Following</span></div></a></h1><a id="notifications" href="/notifications/">Notifications</a></header><main><article>Native post</article></main>`);
  const brand = p.document.getElementById('brand');
  assert.equal(brand.getAttribute('aria-label'), 'Instagram');
  assert.ok(brand.hasAttribute('data-jf-wordmark'));
  assert.equal(p.window.getComputedStyle(p.document.getElementById('native-heading')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('notifications')).display, 'none');
  assert.equal(brand.href, 'https://www.instagram.com/?variant=following');
  assert.deepEqual(p.redirects, []);
  brand.dispatchEvent(new p.window.MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
});

test('the outgoing feed keeps its wordmark until the notifications header renders', async () => {
  const p = page('<header><h1><a href="/"><div><svg aria-label="Back"><title>Back</title></svg><span>Following</span></div></a></h1></header><main>Feed</main>');
  const link = p.document.querySelector('h1 a');
  p.window.history.pushState({}, '', '/notifications/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(p.window.getComputedStyle(link.firstElementChild).display, 'none', 'The outgoing Following heading must stay concealed after the URL changes');
  assert.equal(link.getAttribute('aria-label'), 'Instagram');
  assert.ok(link.hasAttribute('data-jf-wordmark'));
  p.document.querySelector('main').textContent = 'Loading notifications';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(link.firstElementChild).display, 'none');
  link.innerHTML = '<span>Notifications</span>';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(link.hasAttribute('data-jf-wordmark'), false);
  assert.equal(link.getAttribute('aria-label'), null);
  assert.notEqual(p.window.getComputedStyle(link.firstElementChild).display, 'none');
  assert.deepEqual(p.redirects, []);
});

test('the wordmark follows Instagram header rerenders and leaves other pages native', async () => {
  const p = page('<header><h1 id="heading"></h1></header>');
  const native = '<div><svg aria-label="Back"><title>Back</title></svg><span>Following</span></div>';
  const heading = p.document.getElementById('heading');
  heading.innerHTML = `<a href="/">${native}</a>`;
  await new Promise(resolve => setTimeout(resolve, 0));
  const link = heading.querySelector('a');
  assert.equal(link.getAttribute('aria-label'), 'Instagram');
  link.innerHTML = native;
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(link.getAttribute('aria-label'), 'Instagram', 'React may replace only the link’s children');
  assert.equal(p.window.getComputedStyle(link.firstElementChild).display, 'none');
  p.window.history.pushState({}, '', '/friend/');
  link.innerHTML = '<span>friend</span>';
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(link.getAttribute('aria-label'), null);
  assert.equal(link.hasAttribute('data-jf-wordmark'), false);
  assert.notEqual(p.window.getComputedStyle(link.firstElementChild).display, 'none');
  assert.deepEqual(p.redirects, []);
});

test('Home links point at Following, including opening in a new tab', () => {
  const p = page(`<nav><a id="logo" href="/"><svg aria-label="Instagram"></svg></a>
    <a id="home" href="https://www.instagram.com/"><svg aria-label="Home"></svg></a>
    <a id="hash" href="/#">Notifications</a></nav>`);
  for (const id of ['home', 'logo']) assert.equal(p.document.getElementById(id).href, 'https://www.instagram.com/?variant=following');
  assert.equal(p.document.getElementById('hash').getAttribute('href'), '/#');
  p.window.close();
});

test('Home clicks bypass Instagram’s original recommended-feed handler', () => {
  const p = page('<a id="home" href="/"><svg aria-label="Home"><path></path></svg></a>', '/friend/');
  let nativeHandled = false;
  p.document.getElementById('home').addEventListener('click', () => { nativeHandled = true; });
  const click = new p.window.MouseEvent('click', { bubbles: true, cancelable: true, button: 0 });
  p.document.querySelector('path').dispatchEvent(click);
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  assert.equal(nativeHandled, false);
  assert.equal(click.defaultPrevented, true);
  p.window.close();
});

test('Search focuses the native input when it opens', () => {
  const p = page('<main><input aria-label="Search input"></main>', '/explore/');
  assert.equal(p.document.activeElement, p.document.querySelector('input'));
});

test('Search hides the Explore loader before tiles arrive and keeps its own loading state', () => {
  const p = page(`<main><div>
    <div><input aria-label="Search input"><div id="search-loading" role="progressbar"></div></div>
    <div><div id="explore-loading" role="progressbar"><svg aria-label="Loading..."></svg></div></div>
  </div></main><aside><div id="messages-loading" role="progressbar"></div></aside>`, '/explore/');
  assert.equal(p.window.getComputedStyle(p.document.getElementById('explore-loading')).display, 'none');
  for (const id of ['search-loading', 'messages-loading']) {
    assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
  }
});

test('Search focuses an input rendered later without reclaiming focus after updates', async () => {
  const p = page('<main></main><textarea aria-label="Message"></textarea>', '/explore/search/');
  p.document.querySelector('main').innerHTML = '<input aria-label="Search input"><div id="results"></div>';
  await new Promise(resolve => setTimeout(resolve, 0));
  const input = p.document.querySelector('input');
  assert.equal(p.document.activeElement, input);
  input.value = 'kodak';
  const message = p.document.querySelector('textarea');
  message.focus();
  p.document.getElementById('results').textContent = 'Account results';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.document.activeElement, message);
  assert.equal(input.value, 'kodak');

  p.window.history.pushState({}, '', '/friend/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  p.window.history.pushState({}, '', '/explore/search/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(p.document.activeElement, input);
  assert.equal(input.value, 'kodak');
});

test('disabling Explore hiding restores its loader and leaves focus native', async () => {
  const p = page(`<main><div><div><input aria-label="Search input"></div>
    <div><div id="loader" role="progressbar"></div></div></div></main>`, '/explore/', { hideExplore: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.notEqual(p.document.activeElement, p.document.querySelector('input'));
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('loader')).display, 'none');
  p.change({ hideExplore: { newValue: true } });
  assert.equal(p.document.activeElement, p.document.querySelector('input'));
  assert.equal(p.window.getComputedStyle(p.document.getElementById('loader')).display, 'none');
  p.change({ hideExplore: { newValue: false } });
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('loader')).display, 'none');
});

test('Search retains its input and account results while Explore posts disappear', () => {
  const p = page(`<main><div><div id="search"><input aria-label="Search input"></div>
    <div id="results"><a href="/friend/">Friend</a></div>
    <div id="grid"><div><a id="tile" href="/p/ABC/"><img alt="Recommended photo"></a></div></div></div></main>`, '/explore/');
  assert.equal(p.document.documentElement.dataset.jfRoute, 'search');
  assert.equal(p.window.getComputedStyle(p.document.getElementById('grid')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('search')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('results')).display, 'none');
  assert.deepEqual(p.redirects, []);
  p.window.close();
});

test('Following preserves Instagram’s native empty state and Stories rail', () => {
  const nativeContent = `<div><div id="stories" role="menu"><a href="/stories/friend/123/">Friend's story</a></div>
    <div id="empty"><span>Get fresh updates here when you follow accounts</span>
      <input placeholder="Search for a friend or creator..."><button>Follow</button></div></div>`;
  const p = page(`<main>${nativeContent}</main>`);
  assert.equal(p.document.querySelector('main').innerHTML, nativeContent);
  assert.equal(p.document.getElementById('jf-empty'), null);
  for (const id of ['empty', 'stories']) {
    for (let node = p.document.getElementById(id); node && node !== p.document.body; node = node.parentElement) {
      assert.notEqual(p.window.getComputedStyle(node).display, 'none', id);
    }
  }
  p.window.close();
});

test('a native photo arriving after the empty state becomes visible', async () => {
  const p = page('<main><div><span>Get fresh updates here when you follow accounts</span></div></main>');
  p.document.querySelector('main > div').remove();
  p.document.querySelector('main').insertAdjacentHTML('afterbegin', '<article id="arrived">New followed photo</article>');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(p.document.getElementById('jf-empty'), null);
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('arrived')).display, 'none');
  p.window.close();
});

test('filtered feed posts retain a tiny measurable slot for Instagram’s virtual scrolling', () => {
  const p = page('<main><div style="padding-bottom: 18000px"><article id="ad"><header><span>Sponsored</span></header><img></article><article id="friend"><img></article></div></main>');
  const ad = p.document.getElementById('ad');
  const style = p.window.getComputedStyle(ad);
  assert.notEqual(style.display, 'none', 'Instagram must still be able to measure the article');
  assert.equal(style.visibility, 'hidden');
  assert.ok(parseFloat(style.minHeight) > 0, 'A zero-height item can stall the native virtual list');
  assert.ok(parseFloat(style.maxHeight) <= 1, 'The filtered content should not leave a post-sized gap');
  assert.equal(style.overflow, 'hidden');
  assert.equal(ad.parentElement.style.paddingBottom, '18000px', 'Instagram owns its virtualization offsets');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('friend')).visibility, 'hidden');
});

test('Following filters labeled posts and account suggestions while preserving captions', () => {
  const p = page(`<nav><a id="reels" href="/reels/">Reels</a></nav><main><div>
    <article id="suggested"><header><span>Suggested for you</span><button>Follow</button></header><img></article>
    <article id="sponsored"><header><span>Sponsored</span></header><img></article>
    <article id="friend"><header>Friend</header><img><div>Suggested for you</div><button>Like</button>
      <a href="/explore/people/">A link in a caption</a></article>
    <section id="suggested-posts"><h2>Suggested posts</h2></section>
    <section id="suggested-reels"><h3>Suggested reels</h3></section>
    <section id="discover"><h4>Discover people</h4></section>
    <aside><div id="account"><a href="/me/">My profile</a><button>Switch</button></div>
      <div id="suggested-accounts"><div><span>Suggested for you</span><a href="/explore/people/">See all</a></div>
        <div><a href="/stranger/">Stranger</a><button>Follow</button></div></div>
      <footer id="footer">About Instagram</footer></aside></div></main>`);
  for (const id of ['reels', 'suggested-accounts']) assert.equal(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
  for (const id of ['suggested', 'sponsored']) assert.equal(p.window.getComputedStyle(p.document.getElementById(id)).visibility, 'hidden', id);
  for (const id of ['friend', 'suggested-posts', 'suggested-reels', 'discover', 'account', 'footer']) {
    for (let node = p.document.getElementById(id); node && node !== p.document.body; node = node.parentElement) {
      assert.notEqual(p.window.getComputedStyle(node).display, 'none', id);
    }
  }
  p.window.close();
});

for (const label of ['Sponsored', 'Paid partnership', 'Suggested for you']) {
  test(`Following hides a div-based post with the ${label} metadata label`, () => {
    const p = page(`<main><article id="filtered"><div><div>
      <div><div><a href="/creator/">Creator</a><a href="/p/ABC/">1h</a><div><span>${label}</span></div></div>
        <button><svg aria-label="More options"></svg></button></div>
      <div><img alt="Photo"></div></div><div><button><svg aria-label="Like"></svg></button><div>Caption</div></div></div></article>
      <article id="native"><div><div><a href="/friend/">Friend</a><button><svg aria-label="More options"></svg></button></div>
        <img alt="Photo"><div><span>${label}</span></div><button>Like</button></div></article></main>`);
    assert.equal(p.window.getComputedStyle(p.document.getElementById('filtered')).visibility, 'hidden');
    assert.notEqual(p.window.getComputedStyle(p.document.getElementById('native')).visibility, 'hidden');
    assert.deepEqual(p.redirects, []);
  });
}

test('a sponsored label arriving during playback hides the post and pauses its video', async () => {
  const p = page('<main><article><header><span id="label"></span></header><video></video></article></main>');
  const video = p.document.querySelector('video');
  let pauses = 0;
  Object.defineProperty(video, 'paused', { get: () => pauses > 0 });
  video.pause = () => pauses++;
  p.document.getElementById('label').textContent = 'Sponsored';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
  assert.equal(pauses, 1);
  p.document.getElementById('label').textContent = 'Friend';
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).visibility, 'hidden');
});

test('the suggestion preference restores filtered posts live and hides later arrivals', async () => {
  const p = page('<main><article><header><span>Sponsored</span></header><img></article></main>', '/?variant=following', { hideSuggestions: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  const post = p.document.querySelector('article');
  assert.notEqual(p.window.getComputedStyle(post).visibility, 'hidden');
  p.change({ hideSuggestions: { newValue: true } });
  assert.equal(p.window.getComputedStyle(post).visibility, 'hidden');
  p.document.querySelector('main').insertAdjacentHTML('beforeend', '<article id="later"><header><span>Suggested for you</span></header><img></article>');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.getElementById('later')).visibility, 'hidden');
  p.change({ hideSuggestions: { newValue: false } });
  for (const article of p.document.querySelectorAll('article')) assert.notEqual(p.window.getComputedStyle(article).visibility, 'hidden');
});

test('labeled posts remain native on intentionally opened profiles and photo viewers', () => {
  for (const path of ['/creator/', '/p/PHOTO/']) {
    const p = page('<main><article><header><span>Sponsored</span><span>Suggested for you</span></header><img></article></main>', path);
    assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
    assert.deepEqual(p.redirects, []);
  }
});

test('Following leaves inline Similar accounts controls untouched', () => {
  const p = page(`<main><article><button id="button"><svg aria-label="Similar accounts"></svg></button>
    <div id="role-button" role="button"><svg aria-label="Similar accounts"></svg></div></article></main>`);
  for (const id of ['button', 'role-button']) assert.notEqual(p.window.getComputedStyle(p.document.getElementById(id)).display, 'none', id);
  p.window.close();
});

test('Following feed videos keep native playback', () => {
  const p = page('<main><article><video></video></article></main>');
  const video = p.document.querySelector('video');
  let pauses = 0;
  video.pause = () => { pauses += 1; }; // jsdom has no media playback engine.
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 0);
  p.window.close();
});

test('hidden suggested videos cannot start playing', () => {
  const p = page('<main><article><header><span>Suggested for you</span></header><video></video></article></main>');
  const video = p.document.querySelector('video');
  let pauses = 0;
  video.pause = () => { pauses += 1; };
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 1);
  p.window.close();
});

test('a video permalink using /p/ returns to Following instead of a blank post', async () => {
  const p = page('<main><article><video></video></article></main>', '/p/VIDEO/');
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('the media presentation contract identifies only standalone videos', () => {
  const p = page(`<main>
    <article id="video"><video></video></article>
    <article id="carousel"><video></video><button aria-label="Go to slide 1"></button></article>
    <article id="photo"><img alt="Photo"></article>
  </main>`, '/direct/inbox/');
  for (const id of ['video', 'carousel', 'photo']) {
    const article = p.document.getElementById(id);
    assert.equal(article.hasAttribute('data-jf-standalone-video'), id === 'video', id);
    assert.equal(p.window.getComputedStyle(article).display === 'none', id === 'video', id);
  }
});

test('media classification follows relabeled carousel controls', async () => {
  const p = page('<main><article><video></video><button aria-label="Next"></button></article></main>', '/direct/inbox/');
  const article = p.document.querySelector('article');
  const control = p.document.querySelector('button');
  control.setAttribute('aria-label', 'Go to slide 1');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(article.hasAttribute('data-jf-standalone-video'), false);
  assert.notEqual(p.window.getComputedStyle(article).display, 'none');
  control.setAttribute('aria-label', 'Next');
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(article.hasAttribute('data-jf-standalone-video'), true);
  assert.equal(p.window.getComputedStyle(article).display, 'none');
});

test('profile Story highlights and native suggestion controls remain visible', () => {
  const p = page(`<main><header><img alt="Friend's profile picture"><button id="similar"><svg aria-label="Similar accounts"></svg></button></header>
    <div role="menu" id="highlights"><ul><li><button>Travel highlight</button></li></ul></div>
    <article id="photo"><img alt="Photo"></article></main>`, '/friend/');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('similar')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('highlights')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('header > img')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('photo')).display, 'none');
  p.window.close();
});

test('profile grids preserve Instagram’s account-prefixed Reel permalinks', () => {
  const p = page('<main><a id="missed" href="/friend/reel/ABC/"><svg aria-label="Clip"></svg></a><a id="photo" href="/friend/p/PHOTO/">Photo</a></main>', '/friend/');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('missed')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('photo')).display, 'none');
  p.window.close();
});

test('account-prefixed Reel URLs are blocked when opened directly', () => {
  const p = page('<main>Reel player</main>', '/friend/reel/ABC/');
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
  p.window.close();
});

test('recommendation words in a profile bio do not erase its header', () => {
  const p = page('<main><header id="bio"><span>Suggested for you</span><img alt="Profile picture"></header><div><a href="/friend/p/PHOTO/">Photo</a></div></main>', '/friend/');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('bio')).display, 'none');
  p.window.close();
});

test('Instagram’s div-based Similar accounts control stays visible on profiles', () => {
  const p = page('<main><div id="suggest" role="button"><div><svg aria-label="Similar accounts"></svg></div></div></main>', '/friend/');
  assert.notEqual(p.window.getComputedStyle(p.document.getElementById('suggest')).display, 'none');
  p.window.close();
});

test('native suggestions inserted inside the profile header stay visible with its details and highlights', async () => {
  const p = page(`<main><div><header id="profile"><div id="avatar"><img alt="Profile picture"></div>
    <section id="details"><h2>kodak</h2><button id="relationship">Follow</button></section>
    <section id="recommendations"></section>
    <section id="highlights"><div role="menu"><a href="/stories/highlights/123/">Story highlight</a></div></section></header>
    <div id="tabs" role="tablist"><a href="/kodak/">Posts</a></div>
    <div id="photos"><a href="/kodak/p/PHOTO/">Photo</a></div></div></main>`, '/kodak/');
  p.document.getElementById('relationship').textContent = 'Following';
  p.document.getElementById('recommendations').innerHTML = '<div><div><h4>Suggested for you</h4></div><a href="/explore/people/">See all</a></div><div><a href="/stranger/">Stranger</a><button>Follow</button></div>';
  await new Promise(resolve => setTimeout(resolve, 10));
  for (const id of ['profile', 'avatar', 'details', 'recommendations', 'highlights', 'tabs', 'photos']) {
    for (let node = p.document.getElementById(id); node && node !== p.document.body; node = node.parentElement) {
      assert.notEqual(p.window.getComputedStyle(node).display, 'none', id);
    }
  }
  assert.equal(p.document.querySelectorAll('[data-jf-hidden]').length, 0);
  p.window.close();
});

test('a carousel remains visible when Instagram preloads a video slide', async () => {
  const p = page('<main><article id="carousel"><img alt="Photo"><button aria-label="Next">Next</button><button aria-label="Go to slide 1"></button><button aria-label="Go to slide 2"></button></article></main>');
  const carousel = p.document.getElementById('carousel');
  carousel.insertAdjacentHTML('beforeend', '<video></video>');
  await new Promise(resolve => setTimeout(resolve, 10));
  assert.notEqual(p.window.getComputedStyle(carousel).display, 'none');
  assert.equal(p.document.getElementById('jf-empty'), null);
  p.window.close();
});

test('opening a mixed carousel keeps its native post instead of redirecting to Following', () => {
  const p = page('<main><article><img alt="Photo"><video></video><button aria-label="Go to slide 1"></button><button aria-label="Go to slide 2"></button></article></main>', '/p/CAROUSEL/');
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
  p.window.close();
});

test('video slides inside a followed carousel keep native playback', () => {
  const p = page('<main><article><video></video><button aria-label="Go to slide 1"></button><button aria-label="Go to slide 2"></button></article></main>');
  const video = p.document.querySelector('video');
  let pauses = 0;
  video.pause = () => { pauses += 1; };
  video.dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 0);
  p.window.close();
});


test('Home always opens Following even if removed preferences were previously saved', async () => {
  const p = page('<main>Home</main>', '/', { enabled: false, alwaysFollowing: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.redirects, ['https://www.instagram.com/?variant=following']);
});

test('Reels preference restores dedicated navigation and native video playback', async () => {
  const p = page('<nav><a id="reels" href="/reels/">Reels</a></nav><main><article><video></video></article></main>', '/reel/ABC/', { blockReels: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.redirects, []);
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#reels')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
  let pauses = 0;
  p.document.querySelector('video').pause = () => pauses++;
  p.document.querySelector('video').dispatchEvent(new p.window.Event('play'));
  assert.equal(pauses, 0);
});

test('Explore preference restores discovery without changing Reels blocking', async () => {
  const p = page('<main><input aria-label="Search"><a id="tile" href="/p/ABC/">Discovery post</a></main>', '/explore/', { hideExplore: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#tile')).display, 'none');
  p.window.history.pushState({}, '', '/explore/tags/photo/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.deepEqual(p.redirects, []);
});

test('suggestion preference restores the Following sidebar in place', async () => {
  const p = page('<main><section id="suggestions"><h4>Suggested for you</h4><a href="/explore/people/">See all</a><button>Follow</button></section><article>A native post</article></main>', '/?variant=following', {});
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('#suggestions')).display, 'none');
  p.change({ hideSuggestions: { newValue: false } });
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#suggestions')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('article')).display, 'none');
});

test('Stories can be hidden without hiding native posts and restored live', async () => {
  const p = page('<main><div aria-label="Stories" id="rail"><a href="/stories/friend/12/">Friend</a></div><article id="post">Photo</article></main>', '/?variant=following', { hideStories: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('#rail')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#post')).display, 'none');
  p.change({ hideStories: { newValue: false } });
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#rail')).display, 'none');
  p.change({ hideStories: { newValue: true } });
  p.window.history.pushState({}, '', '/stories/friend/12/');
  p.window.dispatchEvent(new p.window.PopStateEvent('popstate'));
  assert.equal(p.redirects.length, 1);
});


test('Firefox isolated globals load saved preferences without accessing page globals', async () => {
  const p = page('<main>Explore</main>', '/explore/tags/photo/', { hideExplore: false }, true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.redirects, []);
  assert.equal(p.document.documentElement.dataset.jfRoute, 'other');
});

test('Story hiding collapses the native menu rail including its paging control', async () => {
  const p = page('<main><div role="menu" id="rail"><ul><li><a href="/stories/highlights/123/">Highlight</a></li></ul><button>Next</button></div><div role="menu" id="other">Account menu</div><article>Photo</article></main>', '/person/', { hideStories: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('#rail')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#other')).display, 'none');
});

test('a preference changed during startup wins over a stale storage read', async () => {
  let finish;
  const saved = new Promise(resolve => { finish = resolve; });
  const p = page('<main>Story</main>', '/stories/friend/12/', saved);
  assert.deepEqual(p.redirects, []);
  p.change({ hideStories: { newValue: false } });
  finish({ hideStories: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.deepEqual(p.redirects, []);
  assert.equal(p.document.documentElement.dataset.jfRoute, 'stories');
  p.change({ hideStories: { newValue: true } });
  assert.equal(p.redirects.length, 1);
});

test('Story hiding removes the native button rail when supplied on Following', async () => {
  const p = page('<main><div role="presentation" id="rail"><div><ul><li><div role="button" aria-label="Story by friend, not seen">Friend</div></li></ul></div><button>Next</button></div><article id="post">Native photo</article></main>', '/?variant=following', { hideStories: true });
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(p.window.getComputedStyle(p.document.querySelector('#rail')).display, 'none');
  assert.notEqual(p.window.getComputedStyle(p.document.querySelector('#post')).display, 'none');
  assert.deepEqual(p.redirects, []);
});
