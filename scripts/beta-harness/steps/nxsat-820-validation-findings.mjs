/**
 * NXSAT-820 validation findings — evidence that each fix is on screen, and that each check
 * could have failed.
 *
 * The findings came from a side-by-side review of the app against the UX prototype
 * (`validation bugs.docx`, 10 Dec 2026). Each step below asserts the claim of one finding by
 * measuring the rendered app, not by checking that something is present:
 *
 * - 6  page background is the design's `surface`, in dark AND light (compared with probes that
 *      resolve the same tokens, and shown to differ from the old `surface-container-low`).
 * - 4  Configurable View draws the folder-with-person glyph, and Browse does not.
 * - 5  Ask Agent is always in the header (as in the prototype), sits left of the field, and is disabled.
 * - 7  opening Search grows the field through intermediate widths, and with reduced motion
 *      requested it does not (the negative control for the same measurement).
 * - 2  a disabled Save Search keeps a muted primary, not Material's neutral grey.
 * - 8  no Hyland word mark in the header; the profile avatar is still there.
 * - 3  the nav rail fits at 900px tall, and DOES scroll at 560px (so the measure can fail).
 *
 * Finding 1 (filter chips wrap) is not changed: the prototype wraps them too (one wrapping flex row).
 *
 * Prerequisites:
 *   export NUXEO_USER=... NUXEO_PASS=...
 *   npm run beta:backend
 *   npx nx serve nuxeo-ui --port 4320        (any port, then set APP_URL)
 *   APP_URL=http://localhost:4320 npm run beta:evidence -- nxsat-820-validation-findings
 */

/** Resolve a CSS declaration to the rendered colour string, using a throwaway probe element. */
async function resolveColor(page, property, value) {
  return page.evaluate(
    ([prop, val]) => {
      const probe = document.createElement('div');
      probe.style.setProperty(prop, val);
      document.body.append(probe);
      const resolved = getComputedStyle(probe).getPropertyValue(prop);
      probe.remove();
      return resolved;
    },
    [property, value],
  );
}

/** Distinct widths strictly between the first and last sample, ignoring 20px at each end. */
function distinctBetween(samples) {
  const lo = samples[0] + 20;
  const hi = samples[samples.length - 1] - 20;
  return [...new Set(samples.filter((w) => w > lo && w < hi))];
}

/** True when no sample is more than 2px narrower than the one before it. */
function neverShrinks(samples) {
  return samples.every((w, i) => i === 0 || w >= samples[i - 1] - 2);
}

/**
 * True when the width eases across several frames: at least 4 distinct values, and no single frame
 * covers more than 60% of the total change. A layout that snaps (an auto width cannot interpolate)
 * moves almost all of it in one frame. Unlike distinctBetween it works when the field shrinks.
 */
function movesSmoothly(samples) {
  const total = Math.abs(samples[samples.length - 1] - samples[0]);
  const largestStep = Math.max(...samples.slice(1).map((w, i) => Math.abs(w - samples[i])));
  return new Set(samples).size >= 4 && total > 0 && largestStep <= total * 0.6;
}

async function widthSamples(page, durationMs) {
  return page.evaluate(async (ms) => {
    const input = document.querySelector('#global-header-search-input');
    const box = document.querySelector('.header-search');
    const wrap = document.querySelector('.header-search-input-wrap');
    const samples = [];
    const wrapSamples = [];
    const start = performance.now();
    input.click();
    await new Promise((done) => {
      const tick = () => {
        samples.push(Math.round(box.getBoundingClientRect().width));
        wrapSamples.push(Math.round(wrap.getBoundingClientRect().width));
        if (performance.now() - start < ms) requestAnimationFrame(tick);
        else done();
      };
      tick();
    });
    return { samples, wrapSamples };
  }, durationMs);
}

export default async function run(page, h) {
  await page.setViewportSize({ width: 1440, height: 900 });

  await h.step('Finding 6: the page background is surface, in dark and in light');
  await h.login();
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme });
    await h.goTo('/#/dashboard');
    await h.expectVisible(`${scheme}: dashboard rendered`, 'sat-app-header');
    // The dashboard paints its own full-height backdrop over body, so that is what the user sees.
    await h.expectVisible(`${scheme}: dashboard page rendered`, 'app-dashboard-page');
    const pageBg = await page.evaluate(
      () => getComputedStyle(document.querySelector('app-dashboard-page')).backgroundColor,
    );
    const bodyBg = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
    const surface = await resolveColor(page, 'background-color', 'var(--mat-sys-surface)');
    const containerLow = await resolveColor(
      page,
      'background-color',
      'var(--mat-sys-surface-container-low)',
    );
    h.check(
      `${scheme}: body background equals --mat-sys-surface`,
      bodyBg === surface,
      `body ${bodyBg}, surface ${surface}`,
    );
    h.check(
      `${scheme}: the visible dashboard backdrop equals --mat-sys-surface`,
      pageBg === surface,
      `app-dashboard-page ${pageBg}, surface ${surface}`,
    );
    h.check(
      `${scheme}: the visible dashboard backdrop is no longer --mat-sys-surface-container-low`,
      pageBg !== containerLow,
      `app-dashboard-page ${pageBg}, container-low ${containerLow}`,
    );
    h.check(
      `${scheme}: body background is no longer --mat-sys-surface-container-low (the old value)`,
      bodyBg !== containerLow,
      `body ${bodyBg}, container-low ${containerLow}`,
    );
    await h.screenshot(`finding-6-dashboard-background-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: 'dark' });

  await h.step('Finding 4: Configurable View draws the folder-with-person icon');
  await h.goTo('/#/dashboard');
  await h.expectVisible('navigation rendered', 'sat-platform-nav .sat-platform-nav-list');
  const icons = await page.evaluate(() => {
    const pick = (needle) => {
      const item = [...document.querySelectorAll('sat-platform-nav a')].find((a) =>
        (a.textContent ?? '').includes(needle),
      );
      const icon = item?.querySelector('mat-icon');
      return {
        found: !!item,
        name: icon?.getAttribute('data-mat-icon-name') ?? null,
        // The person glyph's first path starts "M12 14C12.55"; the plain folder has no such path.
        hasPerson: (icon?.innerHTML ?? '').includes('M12 14C12.55'),
      };
    };
    return { configurable: pick('Configurable View'), browse: pick('Browse') };
  });
  h.check(
    'Configurable View is registered as folder_user',
    icons.configurable.name === 'folder_user',
    JSON.stringify(icons.configurable),
  );
  h.check(
    'Configurable View icon contains the person glyph',
    icons.configurable.hasPerson,
    JSON.stringify(icons.configurable),
  );
  h.check(
    'negative: Browse keeps the plain folder icon (no person glyph)',
    icons.browse.found && !icons.browse.hasPerson,
    JSON.stringify(icons.browse),
  );
  // Nav icons match the prototype: Satori names where Satori has the glyph, registered prototype SVGs otherwise.
  const navIcons = await page.evaluate(() => {
    const out = {};
    for (const a of document.querySelectorAll('sat-platform-nav a')) {
      const label = (a.textContent ?? '').replace(/\s+/g, ' ').trim();
      const icon = a.querySelector('mat-icon');
      out[label] = {
        name: icon?.getAttribute('data-mat-icon-name') ?? null,
        hasSvg: !!icon?.querySelector('svg path, svg use'),
      };
    }
    return out;
  });
  const expectIcon = (needle, name) => {
    const key = Object.keys(navIcons).find((k) => k.includes(needle));
    h.check(
      `nav icon: ${needle} uses ${name} and renders an svg`,
      !!key && navIcons[key].name === name && navIcons[key].hasSvg,
      JSON.stringify(key ? navIcons[key] : navIcons),
    );
  };
  const railAlign = await page.evaluate(() => {
    const mid = (e) => {
      const r = e.getBoundingClientRect();
      return r.x + r.width / 2;
    };
    const logo = document.querySelector('#sat-platform-nav-title-icon svg');
    const icon = document.querySelector('sat-platform-nav a mat-icon');
    return logo && icon ? { logo: mid(logo), icon: mid(icon) } : null;
  });
  h.check(
    'the logo at the top of the rail shares a centre line with the nav icons (within 1px)',
    !!railAlign && Math.abs(railAlign.logo - railAlign.icon) <= 1,
    JSON.stringify(railAlign),
  );
  // The prototype swaps the Hyland mark for three lines on hover. Measured with real pointer
  // movement; a toggle that only ever shows the mark leaves the burger at opacity 0.
  const toggleOpacity = () =>
    page.evaluate(() => {
      const button = document.querySelector('#sat-platform-nav-title-icon');
      const mark = button.querySelector('svg.sat-platform-nav-title-icon');
      return {
        mark: Number(getComputedStyle(mark).opacity),
        lines: Number(getComputedStyle(button, '::after').opacity),
      };
    });
  const toggleIdle = await toggleOpacity();
  await page.locator('#sat-platform-nav-title-icon').hover();
  await page.waitForTimeout(500);
  const toggleHover = await toggleOpacity();
  await page.mouse.move(700, 500);
  await page.waitForTimeout(500);
  const toggleAway = await toggleOpacity();
  h.check(
    'the rail logo shows the Hyland mark at rest',
    toggleIdle.mark === 1 && toggleIdle.lines === 0,
    JSON.stringify(toggleIdle),
  );
  h.check(
    'hovering the rail logo swaps the mark for three lines, as in the prototype',
    toggleHover.mark === 0 && toggleHover.lines === 1,
    JSON.stringify(toggleHover),
  );
  h.check(
    'moving away restores the Hyland mark',
    toggleAway.mark === 1 && toggleAway.lines === 0,
    JSON.stringify(toggleAway),
  );
  // Sidebar size matches the prototype: 24px icons, 56px collapsed rail, 288px expanded.
  const railSize = async () =>
    page.evaluate(() => {
      const panel = document.querySelector('.sat-platform-nav-panel').getBoundingClientRect();
      const svg = document.querySelector('sat-platform-nav a mat-icon svg').getBoundingClientRect();
      return { panel: Math.round(panel.width), icon: Math.round(svg.width) };
    });
  const railCollapsed = await railSize();
  await page.locator('#sat-platform-nav-title-icon').click();
  await page.waitForTimeout(900);
  const railExpanded = await railSize();
  // Typography as the prototype sets it: system UI font, 14px labels, no tracking, and the product
  // name from Layer 0 branding ("Hyland Nuxeo"), not the vendor's fixed "Content Innovation Cloud".
  const navType = await page.evaluate(() => {
    const label = [...document.querySelectorAll('p.sat-platform-nav-item-label')].find(
      (p) => (p.textContent ?? '').trim() === 'Browse',
    );
    const title = document.querySelector('h2.sat-platform-nav-title');
    const l = label && getComputedStyle(label);
    const t = title && getComputedStyle(title);
    return {
      labelFont: l?.fontFamily ?? null,
      labelSize: l?.fontSize ?? null,
      labelTracking: l?.letterSpacing ?? null,
      title: title?.textContent?.trim() ?? null,
      titleFont: t?.fontFamily ?? null,
      titleTracking: t?.letterSpacing ?? null,
    };
  });
  await page.locator('#sat-platform-nav-title-icon').click();
  await page.waitForTimeout(900);
  h.check(
    'nav labels use the prototype’s system UI font at 14px with no added tracking',
    !!navType.labelFont &&
      navType.labelFont.startsWith('system-ui') &&
      !navType.labelFont.includes('Noto') &&
      navType.labelSize === '14px' &&
      navType.labelTracking === 'normal',
    JSON.stringify(navType),
  );
  h.check(
    'the sidebar title is the configured product name in the system UI font, not the vendor literal',
    navType.title === 'Hyland Nuxeo' &&
      !!navType.titleFont &&
      navType.titleFont.startsWith('system-ui') &&
      navType.titleTracking === 'normal',
    JSON.stringify(navType),
  );
  h.check(
    'collapsed rail is 56px wide with 24px icons, as in the prototype',
    railCollapsed.panel === 56 && railCollapsed.icon === 24,
    JSON.stringify(railCollapsed),
  );
  h.check(
    'expanded sidebar is 288px wide with 24px icons, as in the prototype',
    railExpanded.panel === 288 && railExpanded.icon === 24,
    JSON.stringify(railExpanded),
  );
  expectIcon('Dashboard', 'home');
  expectIcon('Clipboard', 'content_paste');
  expectIcon('Personal Space', 'shapes');
  expectIcon('Administration', 'users');
  expectIcon('Tasks', 'checklist');
  expectIcon('Expired Queues', 'hourglass_bottom');
  h.check(
    'negative: no nav item still uses a replaced icon name',
    Object.values(navIcons).every(
      (i) => !['dashboard', 'notepad', 'grid_view', 'settings', 'tasks', 'timer'].includes(i.name),
    ),
    JSON.stringify(navIcons),
  );
  // Label weight matches the prototype: regular (400) for items, 500 for the current page.
  const navWeights = await page.evaluate(() => {
    const w = (needle) => {
      const a = [...document.querySelectorAll('sat-platform-nav a')].find((x) =>
        (x.textContent ?? '').includes(needle),
      );
      const label = a?.querySelector('.sat-platform-nav-item-label');
      return label ? getComputedStyle(label).fontWeight : null;
    };
    const current = document.querySelector(
      'sat-platform-nav a.sat-platform-nav-item-active .sat-platform-nav-item-label',
    );
    return {
      browse: w('Browse'),
      tasks: w('Tasks'),
      current: current ? getComputedStyle(current).fontWeight : null,
    };
  });
  h.check(
    'nav labels are regular weight (400), as in the prototype',
    navWeights.browse === '400' && navWeights.tasks === '400',
    JSON.stringify(navWeights),
  );
  h.check(
    'negative: the current page label is heavier (500) than the others',
    navWeights.current === '500',
    JSON.stringify(navWeights),
  );
  await page.locator('sat-platform-nav a', { hasText: 'Configurable View' }).first().hover();
  await h.screenshot('finding-4-configurable-view-icon-hovered', page.locator('sat-platform-nav'));

  await h.step('Finding 5: Ask Agent is always in the header, left of the field, disabled');
  await h.goTo('/#/dashboard');
  await h.expectVisible('header search rendered', '#global-header-search-input');
  await h.expectVisible('Ask Agent visible while Search is closed', '.header-ask-agent');
  const measureAsk = () =>
    page.evaluate(() => {
      const pills = document.querySelectorAll('.header-ask-agent');
      const pill = pills[0];
      const input = document.querySelector('#global-header-search-input');
      const r = pill.getBoundingClientRect();
      return {
        count: pills.length,
        disabled: pill.getAttribute('aria-disabled') === 'true',
        visible: r.width > 0 && r.height > 0 && getComputedStyle(pill).visibility === 'visible',
        pillRight: Math.round(r.right),
        pillLeft: Math.round(r.left),
        inputLeft: Math.round(input.getBoundingClientRect().left),
        viewport: innerWidth,
        text: pill.textContent.trim(),
      };
    });
  const askClosed = await measureAsk();
  h.check(
    'Ask Agent is announced as disabled while Search is closed',
    askClosed.disabled,
    JSON.stringify(askClosed),
  );
  h.check(
    'Ask Agent sits left of the closed Search field, on screen',
    askClosed.visible && askClosed.pillRight <= askClosed.inputLeft && askClosed.pillLeft >= 0,
    JSON.stringify(askClosed),
  );
  const askStyle = await page.evaluate(() => {
    const a = document.querySelector('.header-ask-agent');
    const cs = getComputedStyle(a);
    return {
      gradientBorder:
        /linear-gradient/.test(cs.backgroundImage) && cs.backgroundClip.includes('border-box'),
      border: cs.borderTopWidth,
      sparkFill: getComputedStyle(a.querySelector('mat-icon path')).fill,
      opacity: cs.opacity,
    };
  });
  h.check(
    'Ask Agent matches the prototype pill: 2px gradient border, gradient sparkle, dimmed while disabled',
    askStyle.gradientBorder &&
      askStyle.border === '2px' &&
      /nxs-ask-agent-gradient/.test(askStyle.sparkFill) &&
      askStyle.opacity === '0.38',
    JSON.stringify(askStyle),
  );
  h.check('Ask Agent has its label', /ask agent/i.test(askClosed.text), askClosed.text);
  await h.screenshot('finding-5-ask-agent-closed', page.locator('sat-app-header'));
  await page.locator('#global-header-search-input').click();
  await h.expectVisible('Ask Agent still visible once Search opens', '.header-ask-agent');
  await page.waitForTimeout(600);
  const askOpen = await measureAsk();
  h.check(
    'opening Search keeps the one Ask Agent button, disabled, left of the field',
    askOpen.count === 1 &&
      askOpen.disabled &&
      askOpen.visible &&
      askOpen.pillRight <= askOpen.inputLeft,
    JSON.stringify(askOpen),
  );
  await h.screenshot('finding-5-ask-agent-pill', page.locator('sat-app-header'));

  // Docked navigation narrows the workspace without changing the viewport; the closed header group must still
  // clear the avatar (centred group, 84px kept free each side) and Ask Agent must follow the workspace width.
  await page.locator('#global-header-search-input').press('Escape');
  await h.goTo('/#/dashboard');
  await page.setViewportSize({ width: 800, height: 900 });
  await h.expectVisible('header search rendered at 800px', '#global-header-search-input');
  const navToggle = page
    .getByRole('button', { name: /expand navigation|toggle navigation menu/i })
    .first();
  await navToggle.click();
  await page.waitForTimeout(700);
  const closedClear = await page.evaluate(() => {
    const box = document.querySelector('.header-search').getBoundingClientRect();
    const avatar = [...document.querySelectorAll('sat-app-header button')]
      .find((e) => /profile/i.test(e.getAttribute('aria-label') ?? ''))
      .getBoundingClientRect();
    const ask = document.querySelector('.header-ask-agent');
    const header = document.querySelector('sat-app-header').getBoundingClientRect();
    return {
      boxRight: Math.round(box.right),
      avatarLeft: Math.round(avatar.left),
      headerWidth: Math.round(header.width),
      askShown: getComputedStyle(ask).display !== 'none',
    };
  });
  h.check(
    'docked navigation at 800px: the closed Search group does not overlap the avatar',
    closedClear.boxRight <= closedClear.avatarLeft,
    JSON.stringify(closedClear),
  );
  // Put the navigation back as it was so later steps measure the layout they expect.
  await page
    .getByRole('button', { name: /collapse navigation|toggle navigation menu/i })
    .first()
    .click();
  await page.waitForTimeout(500);
  await page.setViewportSize({ width: 1440, height: 900 });

  // A configured customer logo (up to 200px wide) must not reach the closed Search group. A probe image stands
  // in for it: the rule is global, so it needs no scoped attribute.
  for (const width of [850, 950, 1050, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    const logo = await page.evaluate(async () => {
      const img = document.createElement('img');
      img.className = 'app-brand-logo';
      img.alt = '';
      img.src =
        'data:image/svg+xml;utf8,<svg xmlns="http://www.w3.org/2000/svg" width="400" height="80"><rect width="400" height="80" fill="gray"/></svg>';
      const actions =
        document.querySelector('[satAppHeaderActions]') ??
        document.querySelector('.sat-app-header-actions');
      actions.before(img);
      // Measure only once the image has decoded: an image still loading has no width, so a
      // "clear of Search" reading taken earlier would pass without testing the cap at all.
      let loaded = true;
      try {
        await img.decode();
      } catch {
        loaded = false;
      }
      const box = img.getBoundingClientRect();
      const visible = getComputedStyle(img).display !== 'none' && box.width > 0;
      const clear = Math.round(
        box.left - document.querySelector('.header-search').getBoundingClientRect().right,
      );
      img.remove();
      return { loaded, visible, width: Math.round(box.width), clear };
    });
    // All four widths leave room for a capped logo, so a hidden or unloaded probe is a failed
    // probe, not a pass: the rule has to be shown to hold on a logo that is actually drawn.
    h.check(
      `${width}px: a loaded, visible customer logo stays clear of the closed Search group`,
      logo.loaded && logo.visible && logo.width > 0 && logo.clear >= 0,
      JSON.stringify(logo),
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  // A long editable page title (a collection's name with rename and cancel controls) in the single-row header.
  // A probe element stands in for it, carrying the shell's scoped attribute so the real rule applies.
  for (const width of [1001, 1060, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(300);
    const title = await page.evaluate(() => {
      const h1 = document.querySelector('h1[satAppHeaderTitle]');
      const probe = document.createElement('div');
      for (const attr of h1.attributes)
        if (attr.name.startsWith('_ngcontent')) probe.setAttribute(attr.name, '');
      probe.className = 'app-shell-page-title';
      probe.setAttribute('satAppHeaderTitle', '');
      probe.innerHTML =
        '<span style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">A very long collection title that keeps going and going for a long way</span>';
      h1.style.display = 'none';
      h1.before(probe);
      const clear = Math.round(
        document.querySelector('.header-search').getBoundingClientRect().left -
          probe.getBoundingClientRect().right,
      );
      probe.remove();
      h1.style.display = '';
      return { clear };
    });
    h.check(
      `${width}px: a long page title stops short of the Search group (>= 0px clear)`,
      title.clear >= 0,
      JSON.stringify(title),
    );
  }
  await page.setViewportSize({ width: 1440, height: 900 });

  await h.step('Finding 7: Search grows through intermediate widths; reduced motion does not');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await h.goTo('/#/dashboard');
  await h.expectVisible('header search rendered', '#global-header-search-input');
  const closedBox = await page.evaluate(() =>
    Math.round(document.querySelector('.header-search').getBoundingClientRect().width),
  );
  const { samples: animated, wrapSamples: animatedWrap } = await widthSamples(page, 700);
  const startW = animated[0];
  const endW = animated[animated.length - 1];
  const between = distinctBetween(animated);
  // The closed box now holds Ask Agent (always present, as in the prototype) beside the 280px Search pill.
  h.check(
    'starts at the closed width (Ask Agent + the 280px pill)',
    Math.abs(startW - closedBox) <= 2 && closedBox >= 280,
    `start ${startW}, closed ${closedBox}`,
  );
  h.check(
    'the Search pill itself starts at 280px',
    Math.abs(animatedWrap[0] - 280) <= 2,
    `pill ${animatedWrap[0]}`,
  );
  h.check('ends much wider than it started', endW > 1000, `end ${endW}`);
  h.check(
    'passes through at least 3 DISTINCT intermediate widths',
    between.length >= 3,
    `distinct intermediate widths: ${between.length} (${between.join(', ')}) of ${animated.length} frames`,
  );
  h.check(
    'the input field itself never shrinks while Search opens',
    neverShrinks(animatedWrap),
    `input widths: ${[...new Set(animatedWrap)].join(', ')}`,
  );
  h.check(
    'the input field starts near its closed width, not squeezed to its minimum',
    animatedWrap[0] >= 240,
    `first input width ${animatedWrap[0]}`,
  );

  await page.emulateMedia({ reducedMotion: 'reduce' });
  await h.goTo('/#/dashboard');
  await h.expectVisible('header search rendered again', '#global-header-search-input');
  const { samples: instant } = await widthSamples(page, 700);
  const instantBetween = distinctBetween(instant);
  h.check(
    'with reduced motion the field still reaches the expanded width (it opened, it just did not animate)',
    instant[instant.length - 1] > 1000,
    `start ${instant[0]}, end ${instant[instant.length - 1]}`,
  );
  h.check(
    'negative control: with reduced motion the field jumps (at most 1 intermediate width)',
    instantBetween.length <= 1,
    `intermediate samples: ${instantBetween.length} of ${instant.length}`,
  );
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await h.step('Finding 2: a disabled Save Search keeps a muted primary, not neutral grey');
  await h.goTo('/#/search');
  await h.expectVisible('search workspace rendered', '.search-workspace__actions');
  const saveColor = await page.evaluate(() => {
    const button = [...document.querySelectorAll('.search-workspace__actions button')].find((b) =>
      /save search/i.test(b.textContent ?? ''),
    );
    return {
      disabled: button?.disabled === true || button?.getAttribute('aria-disabled') === 'true',
      color: button ? getComputedStyle(button).color : null,
    };
  });
  const mutedPrimary = await resolveColor(
    page,
    'color',
    'color-mix(in srgb, var(--mat-sys-primary) 45%, transparent)',
  );
  const neutralGrey = await resolveColor(
    page,
    'color',
    'color-mix(in srgb, var(--mat-sys-on-surface) 38%, transparent)',
  );
  h.check(
    'Save Search is disabled in the empty state',
    saveColor.disabled,
    JSON.stringify(saveColor),
  );
  h.check(
    'Save Search text is the muted primary',
    saveColor.color === mutedPrimary,
    `got ${saveColor.color}, expected ${mutedPrimary}`,
  );
  h.check(
    'negative: it is not Material neutral disabled grey',
    saveColor.color !== neutralGrey,
    `got ${saveColor.color}, grey ${neutralGrey}`,
  );
  await h.screenshot('finding-2-save-search-disabled', page.locator('.search-workspace__actions'));

  await h.step('Finding 8: no Hyland word mark in the header; the profile avatar stays');
  await h.goTo('/#/dashboard');
  await h.expectVisible('header rendered', 'sat-app-header');
  h.check(
    'no sat-word-mark-logo anywhere in the document',
    (await page.locator('sat-word-mark-logo').count()) === 0,
  );
  h.check(
    'no stray brand image in the header without a configured logo',
    (await page.locator('sat-app-header img.app-brand-logo').count()) === 0,
  );
  const headerText = (await page.locator('sat-app-header').innerText()).toUpperCase();
  h.check('header text does not contain HYLAND', !headerText.includes('HYLAND'), headerText);
  h.check(
    'the profile avatar is still in the header',
    (await page
      .locator(
        'sat-app-header [aria-haspopup], sat-app-header button[class*="avatar"], sat-app-header .profile-avatar',
      )
      .count()) > 0,
  );
  await h.screenshot('finding-8-header-without-word-mark', page.locator('sat-app-header'));

  await h.step('Finding 3: the nav rail fits at 900px tall and scrolls at 560px');
  await page.setViewportSize({ width: 1440, height: 900 });
  await h.goTo('/#/browse');
  await h.expectVisible('navigation rendered', 'sat-platform-nav .sat-platform-nav-list');
  const fits = await page.evaluate(() => {
    const list = document.querySelector('sat-platform-nav .sat-platform-nav-list');
    return { scrollH: list.scrollHeight, clientH: list.clientHeight };
  });
  h.check(
    'at 900px tall nothing in the nav rail overflows',
    fits.scrollH <= fits.clientH + 1,
    JSON.stringify(fits),
  );
  await h.screenshot('finding-3-nav-rail-fits-900', page.locator('sat-platform-nav'));
  await page.setViewportSize({ width: 1440, height: 560 });
  await page.waitForTimeout(400);
  await h.screenshot('finding-3-negative-control-560', page.locator('sat-platform-nav'));
  const scrolls = await page.evaluate(() => {
    const list = document.querySelector('sat-platform-nav .sat-platform-nav-list');
    return { scrollH: list.scrollHeight, clientH: list.clientHeight };
  });
  h.check(
    'negative control: at 560px the same measurement reports overflow',
    scrolls.scrollH > scrolls.clientH + 1,
    JSON.stringify(scrolls),
  );
  await page.setViewportSize({ width: 1440, height: 900 });

  await h.step(
    'Finding 5 at a narrow workspace: Ask Agent and the field share a row, nothing spills',
  );
  await page.setViewportSize({ width: 700, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await h.goTo('/#/dashboard');
  await h.expectVisible('header search rendered', '#global-header-search-input');
  // Normal motion on purpose: with reduced motion this layout cannot show a snap.
  const { samples: narrowSamples, wrapSamples: narrowWrap } = await widthSamples(page, 700);
  h.check(
    'narrow: Search grows through at least 3 DISTINCT intermediate widths (no snap)',
    distinctBetween(narrowSamples).length >= 3,
    `widths: ${[...new Set(narrowSamples)].join(', ')}`,
  );
  h.check(
    'narrow: the input field never shrinks while Search opens',
    neverShrinks(narrowWrap),
    `input widths: ${[...new Set(narrowWrap)].join(', ')}`,
  );
  await h.expectVisible('Ask Agent visible once Search opens', '.header-ask-agent');
  await page.waitForTimeout(300);
  const narrowLayout = await page.evaluate(() => {
    const r = (s) => document.querySelector(s).getBoundingClientRect();
    const pill = r('.header-ask-agent');
    const input = r('#global-header-search-input');
    const actions = r('.header-search-actions');
    const header = r('sat-app-header');
    return {
      pillTop: Math.round(pill.top),
      inputTop: Math.round(input.top),
      actionsTop: Math.round(actions.top),
      actionsBottom: Math.round(actions.bottom),
      headerBottom: Math.round(header.bottom),
      pillRight: Math.round(pill.right),
      inputLeft: Math.round(input.left),
    };
  });
  h.check(
    'Ask Agent and the field sit on the same row',
    Math.abs(narrowLayout.pillTop + 20 - (narrowLayout.inputTop + 20)) <= 12 &&
      narrowLayout.pillRight <= narrowLayout.inputLeft,
    JSON.stringify(narrowLayout),
  );
  h.check(
    'the action buttons are on a second row below the field',
    narrowLayout.actionsTop >= narrowLayout.inputTop + 20,
    JSON.stringify(narrowLayout),
  );
  h.check(
    'nothing extends below the header into the page',
    narrowLayout.actionsBottom <= narrowLayout.headerBottom + 1,
    JSON.stringify(narrowLayout),
  );
  await h.screenshot('finding-5-narrow-two-rows');
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await h.step('Finding 7 from a page with its own title: a collection at a narrow workspace');
  const found = await page.request.get(
    `${h.baseUrl}/nuxeo/api/v1/search/lang/NXQL/execute?pageSize=1&query=` +
      encodeURIComponent(
        "SELECT * FROM Document WHERE ecm:primaryType = 'Collection' AND ecm:isTrashed = 0",
      ),
  );
  const collection = (await found.json()).entries?.[0];
  h.requirePrecondition('a collection exists to open', !!collection, 'create one, then re-run');
  await page.setViewportSize({ width: 900, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await h.goTo(`/#/collections/${collection.uid}`);
  await h.expectVisible(
    'collection page title rendered',
    'sat-app-header.has-page-title .app-shell-page-title',
  );
  await h.expectVisible('header search rendered', '#global-header-search-input');
  const { samples: titled, wrapSamples: titledWrap } = await widthSamples(page, 700);
  h.check(
    'collection page: the bar eases to its open width over several frames (no snap from auto)',
    movesSmoothly(titled),
    `widths: ${[...new Set(titled)].join(', ')}`,
  );
  h.check(
    'collection page: the input field eases too, with no single-frame jump',
    movesSmoothly(titledWrap),
    `input widths: ${[...new Set(titledWrap)].join(', ')}`,
  );
  await h.screenshot('finding-7-collection-page-search-open');
  await page.setViewportSize({ width: 1440, height: 900 });

  await h.step(
    'Finding 6 on Browse: one box for tree and contents, a lighter header, as in the prototype',
  );
  for (const scheme of ['dark', 'light']) {
    await page.emulateMedia({ colorScheme: scheme });
    await h.goTo('/#/browse');
    await h.expectVisible(`${scheme}: Browse tabs rendered`, '.mat-mdc-tab-header');
    await h.expectVisible(`${scheme}: folder tree rendered`, 'app-nav-drawer');
    const bg = await page.evaluate(() => {
      const c = (s) => getComputedStyle(document.querySelector(s)).backgroundColor;
      return {
        tree: c('app-nav-drawer'),
        content: c('lib-browse'),
        tabs: c('.mat-mdc-tab-header'),
        header: c('.sat-app-header-content'),
        selected: c('.nxs-document-tree__row--current'),
      };
    });
    const lowest = await resolveColor(
      page,
      'background-color',
      'var(--mat-sys-surface-container-lowest)',
    );
    const low = await resolveColor(
      page,
      'background-color',
      'var(--mat-sys-surface-container-low)',
    );
    const surface = await resolveColor(page, 'background-color', 'var(--mat-sys-surface)');
    h.check(
      `${scheme}: folder tree and contents are one colour`,
      bg.tree === bg.content,
      JSON.stringify(bg),
    );
    h.check(
      `${scheme}: that colour is --mat-sys-surface-container-lowest (the prototype's Browse box)`,
      bg.content === lowest,
      `content ${bg.content}, lowest ${lowest}`,
    );
    h.check(
      `${scheme}: the tab strip matches the box, not hardcoded white`,
      bg.tabs === lowest,
      `tabs ${bg.tabs}, lowest ${lowest}`,
    );
    h.check(
      `${scheme}: the header bar is --mat-sys-surface-container-low (the prototype's header)`,
      bg.header === low,
      `header ${bg.header}, low ${low}`,
    );
    const primaryContainer = await resolveColor(
      page,
      'background-color',
      'var(--mat-sys-primary-container)',
    );
    const secondaryContainer = await resolveColor(
      page,
      'background-color',
      'var(--mat-sys-secondary-container)',
    );
    h.check(
      `${scheme}: the selected tree row is --mat-sys-primary-container`,
      bg.selected === primaryContainer,
      `selected ${bg.selected}, primary ${primaryContainer}`,
    );
    if (scheme === 'dark') {
      // Light resolves both tokens to one colour, so only dark can show the old muted value apart.
      h.check(
        'dark: negative control: the old secondary-container is a different colour, so the check can fail',
        secondaryContainer !== primaryContainer,
        `primary ${primaryContainer}, secondary ${secondaryContainer}`,
      );
    }
    h.check(
      `${scheme}: negative control: box, header and page are three distinct colours, so the checks can fail`,
      new Set([lowest, low, surface]).size === 3,
      `lowest ${lowest}, low ${low}, surface ${surface}`,
    );
    await h.screenshot(`finding-6-browse-surfaces-${scheme}`);
  }
  await page.emulateMedia({ colorScheme: 'dark' });

  await h.step(
    'Header: the profile avatar sits 24px from the edge, as in the prototype, and Search never touches it',
  );
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const width of [1440, 700]) {
    await page.setViewportSize({ width, height: 900 });
    await h.goTo('/#/dashboard');
    await h.expectVisible(`${width}px: avatar rendered`, '.nxs-profile-flyout__trigger');
    const closed = await page.evaluate(() => {
      const a = document.querySelector('.nxs-profile-flyout__trigger').getBoundingClientRect();
      const hd = document.querySelector('sat-app-header').getBoundingClientRect();
      return {
        rightInset: Math.round(hd.right - a.right),
        topInset: Math.round(a.top - hd.top),
        w: Math.round(a.width),
        headerH: Math.round(hd.height),
        bottomInset: Math.round(hd.top + 64 - a.bottom),
      };
    });
    h.check(
      `${width}px: the avatar is 24px from the right edge of the header (prototype: padding 0 24px)`,
      closed.rightInset === 24,
      JSON.stringify(closed),
    );
    h.check(
      `${width}px: the avatar is centred in the 64px bar (12px above and below)`,
      closed.topInset === 12 && closed.bottomInset === 12,
      JSON.stringify(closed),
    );
    await page.locator('#global-header-search-input').click();
    await h.expectVisible(`${width}px: Search open`, '.header-ask-agent');
    await page.waitForTimeout(400);
    const open = await page.evaluate(() => {
      const a = document.querySelector('.nxs-profile-flyout__trigger').getBoundingClientRect();
      const sBox = document.querySelector('.header-search').getBoundingClientRect();
      const acts = document.querySelector('.header-search-actions').getBoundingClientRect();
      const gap = (b) => Math.round(a.left - b.right);
      return {
        searchGap: gap(sBox),
        actionsGap: gap(acts),
        searchTop: Math.round(sBox.top),
        avatarBottom: Math.round(a.bottom),
      };
    });
    // At 700px the open field is on its own row below the avatar, so there is no horizontal neighbour.
    const clearOfAvatar = open.searchGap >= 12 || open.searchTop >= open.avatarBottom;
    h.check(
      `${width}px: the open Search field stays clear of the avatar (>=12px, or on its own row)`,
      clearOfAvatar,
      JSON.stringify(open),
    );
    await h.screenshot(`header-avatar-spacing-${width}`);
  }
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.emulateMedia({ reducedMotion: 'no-preference' });

  await h.step(
    'Search box: text stays inline as a placeholder and Close releases focus, as in the prototype',
  );
  await page.setViewportSize({ width: 1440, height: 900 });
  await h.goTo('/#/dashboard');
  await h.expectVisible('header search rendered', '#global-header-search-input');
  const field = page.locator('#global-header-search-input');
  const idle = await field.evaluate((el) => ({
    placeholder: el.placeholder.trim(),
    label: (el.labels[0]?.textContent ?? '').trim(),
    paddingTop: getComputedStyle(el).paddingTop,
  }));
  h.check(
    'the field shows its name as a placeholder',
    idle.placeholder.length > 0,
    JSON.stringify(idle),
  );
  h.check(
    'a label with the same text still names the control (Label in Name)',
    idle.label === idle.placeholder,
    JSON.stringify(idle),
  );
  await field.click();
  await h.expectVisible('Search open', '.header-search-actions');
  await field.fill('invoice');
  const typed = await field.evaluate((el) => {
    const label = el.labels[0].getBoundingClientRect();
    return {
      paddingTop: getComputedStyle(el).paddingTop,
      captionVisible: label.width > 2 && label.height > 2,
      value: el.value,
    };
  });
  h.check(
    'typing reserves no caption row and shows no floating label above the query',
    typed.captionVisible === false,
    JSON.stringify(typed),
  );
  h.check(
    'typing leaves the input padding unchanged (the old caption layout added 14px above the query)',
    typed.paddingTop === idle.paddingTop,
    `idle ${idle.paddingTop}, typed ${typed.paddingTop}`,
  );
  h.check('the query text is the field value', typed.value === 'invoice', JSON.stringify(typed));
  await h.screenshot('search-typed-inline');
  const focusedBefore = await page.evaluate(
    () => document.activeElement?.id === 'global-header-search-input',
  );
  // Prototype keyline between the close button and the avatar while Search is open (1px by 32px).
  await page.waitForTimeout(600); // let the open animation settle before measuring positions
  const keyline = await page.evaluate(() => {
    const d = document.querySelector('.header-search-divider');
    const close = document.querySelector('.header-search-actions button:last-of-type');
    const avatar = [...document.querySelectorAll('sat-app-header button')].find((e) =>
      /profile/i.test(e.getAttribute('aria-label') ?? ''),
    );
    if (!d || !close || !avatar) return null;
    const r = d.getBoundingClientRect();
    return {
      w: Math.round(r.width),
      h: Math.round(r.height),
      afterClose: r.left >= close.getBoundingClientRect().right,
      beforeAvatar: r.right <= avatar.getBoundingClientRect().left,
      bg: getComputedStyle(d).backgroundColor,
    };
  });
  h.check(
    'a 1px x 32px divider sits between the close button and the avatar',
    !!keyline &&
      keyline.w === 1 &&
      keyline.h === 32 &&
      keyline.afterClose &&
      keyline.beforeAvatar &&
      keyline.bg !== 'rgba(0, 0, 0, 0)',
    JSON.stringify(keyline),
  );
  h.check(
    'negative control: the field is focused before Close is clicked',
    focusedBefore,
    String(focusedBefore),
  );
  await page.locator('.header-search-actions button[aria-label]').first().click();
  // Wait for Close to take effect (the expanded actions are removed) before judging focus: the
  // click alone moves focus to the button, so checking earlier would pass even if Close did nothing.
  await page.locator('.header-search-actions').waitFor({ state: 'detached', timeout: 5000 });
  await page.waitForTimeout(300);
  const after = await page.evaluate(() => ({
    onInput: document.activeElement?.id === 'global-header-search-input',
    tag: document.activeElement?.tagName,
    actionsGone: document.querySelector('.header-search-actions') === null,
  }));
  h.check(
    'Close closed the search (expanded actions removed)',
    after.actionsGone === true,
    JSON.stringify(after),
  );
  h.check(
    'after Close has taken effect the search field is not focused, so no caret keeps blinking',
    after.onInput === false,
    JSON.stringify(after),
  );
  await h.screenshot('search-closed-unfocused');

  await h.step('Health');
  h.note('Not covered: light theme for findings 2, 4, 5, 7, 8; widths other than 1440; RTL.');
  h.note(
    'Console errors for optional config JSON (/agentic-ui-config/*.json), missing thumbnail renditions, the harness sign-out 404 and 403 on Directory.SuggestEntries (facet suggestions) are allow-listed as environmental; any other error still fails.',
  );
  h.expectNoConsoleErrors('no browser console errors (besides environmental 404s)', [
    '/agentic-ui-config/bootstrap.json',
    '/agentic-ui-config/manifest.json',
    '@rendition/thumbnail',
    '/nuxeo/logout',
    'Directory.SuggestEntries',
  ]);
}
