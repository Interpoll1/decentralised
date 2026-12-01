import { looksHuman, makePoll, mockRelay, navigate } from './support/relay.mjs';
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { test, expect } from '@playwright/test';
import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const pollPath = '/poll/poll-first-use-local';

async function verifySettingsPersistence(context, page, testInfo) {
  await mockRelay(context);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Feed', exact: true }).click();
  const posts = page.locator('.toggle-row').filter({ hasText: 'Show posts' });
  const polls = page.locator('.toggle-row').filter({ hasText: 'Show polls' });
  await expect(posts.locator('input')).toBeChecked();
  await posts.locator('label').click();
  await expect(posts.locator('input')).not.toBeChecked();
  await posts.locator('label').click();
  await expect(posts.locator('input')).toBeChecked();
  await polls.locator('label').click();
  await expect(polls.locator('input')).not.toBeChecked();
  await page.getByRole('button', { name: 'Latest', exact: true }).click();
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('interpoll_feed_preferences')))).toMatchObject({
    showPosts: true, showPolls: false, mode: 'latest',
  });
  await page.screenshot({ path: testInfo.outputPath('settings-feed.png'), fullPage: true });
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  const mine = page.locator('.toggle-row').filter({ hasText: 'Always store my posts' });
  await expect(mine.locator('input')).toBeChecked();
  await mine.locator('label').click();
  await page.locator('.field-group').filter({ hasText: 'Keep recent posts' }).locator('select').selectOption('100');
  await expect.poll(async () => page.evaluate(async () => {
    const { PinningService } = await import('/src/services/pinningService.ts');
    return PinningService.getPolicy();
  })).toMatchObject({ myPosts: false, recentPosts: 100 });
  await page.reload();
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await expect(mine.locator('input')).not.toBeChecked();
  await expect(page.locator('.field-group').filter({ hasText: 'Keep recent posts' }).locator('select')).toHaveValue('100');
  await page.screenshot({ path: testInfo.outputPath('settings-storage.png'), fullPage: true });
  expect(errors).toEqual([]);
}

test('mobile settings controls persist actual feed and storage preferences', async ({ context, page }, testInfo) => {
  await verifySettingsPersistence(context, page, testInfo);
});

test.describe('local relay integration', () => {
  let relay;
  let directory;
  const origin = 'http://127.0.0.1:5198';
  test.beforeAll(async () => {
    directory = mkdtempSync(join(tmpdir(), 'interpoll-browser-relay-'));
    relay = spawn(process.execPath, [fileURLToPath(new URL('../community-relay/kit/relay.js', import.meta.url))], {
      windowsHide: true, stdio: 'ignore',
      env: { ...process.env, HOST: '127.0.0.1', PORT: '5198', UPSTREAM_PEERS: '', GUN_DATA_DIR: directory },
    });
    await expect.poll(async () => {
      try { return (await fetch(origin + '/health')).ok; } catch { return false; }
    }, { timeout: 15000 }).toBe(true);
  });
  test.afterAll(async () => {
    if (relay && relay.exitCode === null) {
      await new Promise(resolve => { relay.once('exit', resolve); relay.kill(); });
    }
    if (directory) rmSync(directory, { recursive: true, force: true });
  });
  test('bundled Gun replicates a poll between two fresh browser profiles', async ({ browser }) => {
    const profiles = [await browser.newContext(), await browser.newContext()];
    try {
      const pages = [];
      const id = `poll-${Date.now()}-relay-smoke`;
      for (const profile of profiles) {
        await profile.addInitScript(base => {
          localStorage.setItem('interpoll_relay_config', JSON.stringify({
            websocket: base.replace('http:', 'ws:'), gun: base + '/gun', api: base,
          }));
          localStorage.setItem('interpoll_peer_prefs', JSON.stringify({ usePrivate: false, usePublic: false }));
        }, origin);
        await mockRelay(profile, makePoll(), origin);
        const page = await profile.newPage(); pages.push(page);
        await page.goto('/settings');
        await page.evaluate(async base => {
          const { GunService } = await import('/src/services/gunService.ts');
          GunService.reconnect([base + '/gun']);
        }, origin);
      }
      await pages[1].evaluate(async id => {
        const { GunService } = await import('/src/services/gunService.ts');
        GunService.getGun().get('polls').get(id).on((data, _key, _message, event) => {
          if (data?.question === 'Local relay transport fixture') {
            window.__replicatedPoll = { id: data.id, question: data.question }; event?.off();
          }
        });
      }, id);
      await pages[0].evaluate(async id => {
        const { GunService } = await import('/src/services/gunService.ts');
        GunService.getGun().get('polls').get(id).put({ id, question: 'Local relay transport fixture', dataVersion: 'v5' });
      }, id);
      await expect.poll(() => pages[1].evaluate(() => window.__replicatedPoll), { timeout: 15000 })
        .toEqual({ id, question: 'Local relay transport fixture' });
    } finally { await Promise.all(profiles.map(profile => profile.close())); }
  });
});

test.describe('desktop settings', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });
  test('settings controls persist actual feed and storage preferences', async ({ context, page }, testInfo) => {
    await verifySettingsPersistence(context, page, testInfo);
  });
});

test('a fresh visitor can choose an answer through its label after tour timers expire', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath);
  await expect(page.getByRole('heading', { name: 'Which day should we meet?' })).toBeVisible();
  // Cover both automatic-tour delays (1.5s welcome and 3s navigation update).
  await page.waitForTimeout(3300);
  await expect(page.getByRole('dialog', { name: 'Echo tour' })).toHaveCount(0);
  const submit = page.getByRole('button', { name: 'Submit Vote', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByText('Friday evening', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Friday evening' })).toBeChecked();
  await expect(submit).toBeEnabled();
  await page.getByText('Saturday morning', { exact: true }).click();
  await expect(page.getByRole('radio', { name: 'Saturday morning' })).toBeChecked();
  await expect(page.getByRole('radio', { name: 'Friday evening' })).not.toBeChecked();
});

test('multiple-choice labels select and clear independent answers', async ({ context, page }) => {
  await mockRelay(context, makePoll({ allowMultipleChoices: true }));
  await page.goto('/community/community-first-use-local' + pollPath);
  const submit = page.getByRole('button', { name: 'Submit Vote', exact: true });
  await expect(submit).toBeDisabled();
  await page.getByText('Friday evening', { exact: true }).click();
  await expect(submit).toBeEnabled();
  await page.getByText('Saturday morning', { exact: true }).click();
  await expect(page.getByRole('checkbox', { name: 'Friday evening' })).toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Saturday morning' })).toBeChecked();
  await page.getByText('Friday evening', { exact: true }).click();
  await expect(submit).toBeEnabled();
  await page.getByText('Saturday morning', { exact: true }).click();
  await expect(submit).toBeDisabled();
});

test('an active Home tour pauses on a poll and resumes on Home', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => localStorage.setItem('interpoll_onboarding_complete', 'true'));
  await page.goto('/home');
  const tour = page.getByRole('dialog', { name: 'Echo tour' });
  await expect(tour).toBeVisible({ timeout: 15000 });
  await tour.getByRole('button', { name: 'Next', exact: true }).click();
  const position = await tour.locator('.bc-count').innerText();
  await navigate(page, pollPath);
  await expect(tour).toHaveCount(0);
  await page.waitForTimeout(3300);
  await expect(tour).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('interpoll_bit_tour_v1'))).toBeNull();
  await navigate(page, '/home');
  await expect(tour).toBeVisible();
  await expect(tour.locator('.bc-count')).toHaveText(position);
});

test('leaving Home during the welcome delay does not start the tour over a poll', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => localStorage.setItem('interpoll_onboarding_complete', 'true'));
  await page.goto('/home');
  await navigate(page, pollPath);
  await expect(page.getByRole('heading', { name: 'Which day should we meet?' })).toBeVisible();
  await page.waitForTimeout(3300);
  await expect(page.getByRole('dialog', { name: 'Echo tour' })).toHaveCount(0);
});

test('selecting an answer records a local vote and shows results with the receipt tucked below', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath);
  await page.getByText('Friday evening', { exact: true }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  // Voters stay on the poll and see the tally first; the receipt is one tap away.
  const receipt = page.locator('.vote-receipt-details');
  await expect(receipt).toBeVisible({ timeout: 20000 });
  await expect(page).toHaveURL(new RegExp(`${pollPath}$`));
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem('voted-polls') || '[]')))
    .toContain('poll-first-use-local');
  await expect(page.getByText("You've already voted in this poll!", { exact: true })).toBeVisible();
  await expect(page.getByText('Results are hidden until you vote', { exact: true })).toHaveCount(0);
  await receipt.locator('summary').click();
  await receipt.getByRole('button', { name: 'Open full receipt page' }).click();
  await expect(page).toHaveURL(/\/receipt/);
  await expect(page.locator('ion-router-outlet > .ion-page:not(.ion-page-hidden)')).toHaveCount(1);
  await page.goBack();
  await expect(page.getByText("You've already voted in this poll!", { exact: true })).toBeVisible();
});

test('multiple-choice submission records both option IDs in the local vote', async ({ context, page }) => {
  await mockRelay(context, makePoll({ allowMultipleChoices: true }));
  await page.goto(pollPath);
  await page.getByText('Friday evening', { exact: true }).click();
  await page.getByText('Saturday morning', { exact: true }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  await expect(page.locator('.vote-receipt-details')).toBeVisible({ timeout: 20000 });
  const choices = await page.evaluate(async () => {
    const { StorageService } = await import('/src/services/storageService.ts');
    const votes = await StorageService.getVotesByPoll('poll-first-use-local');
    return votes.at(-1)?.optionIds;
  });
  expect(choices).toEqual(['friday', 'saturday']);
});

test.describe('desktop keyboard input', () => {
  test.use({ viewport: { width: 1280, height: 900 }, isMobile: false, hasTouch: false });

  test('a long answer wraps and can be selected with the keyboard', async ({ context, page }) => {
    const poll = makePoll();
    poll.options[0].text = 'Friday evening after work, with enough time for everyone to arrive and join the conversation';
    await mockRelay(context, poll);
    await page.goto(pollPath);
    const radio = page.getByRole('radio', { name: poll.options[0].text });
    await radio.focus();
    await page.keyboard.press('Space');
    await expect(radio).toBeChecked();
    await expect(page.getByRole('button', { name: 'Submit Vote', exact: true })).toBeEnabled();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  });
});

test('a first-time visitor can skip setup and land on the feed with safe defaults', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto('/');
  await expect(page).toHaveURL(/\/onboarding$/);
  await page.getByRole('button', { name: 'Look around first', exact: true }).click();
  await expect(page).toHaveURL(/\/home$/);
  await expect(page.locator('.hp-root')).toBeVisible();
  expect(await page.evaluate(() => ({
    onboarding: localStorage.getItem('interpoll_onboarding_complete'),
    filter: localStorage.getItem('interpoll_moderation_onboarding_complete'),
  }))).toEqual({ onboarding: 'true', filter: 'true' });
  await page.waitForTimeout(3300);
  await expect(page.getByRole('dialog', { name: 'Echo tour' })).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('interpoll_bit_navswap_v1'))).toBe('1');
  await page.reload();
  await page.waitForTimeout(3800);
  await expect(page.getByText('Make the tabs yours')).toHaveCount(0);
});

test('a poll past its deadline shows as ended and offers no vote, even if never flagged expired', async ({ context, page }) => {
  await mockRelay(context, makePoll({ createdAt: Date.now() - 2 * 86400000, expiresAt: Date.now() - 60000, isExpired: false }));
  await page.goto(pollPath);
  await expect(page.getByRole('heading', { name: 'Which day should we meet?' })).toBeVisible();
  await expect(page.getByText('Ended').first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'Submit Vote', exact: true })).toHaveCount(0);
});

test('after voting, a public poll invites sharing and renders a share image', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath);
  await expect(page.getByRole('button', { name: 'Share poll' })).toBeVisible();
  await page.getByText('Friday evening', { exact: true }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  const ask = page.locator('.share-ask');
  await expect(ask).toBeVisible({ timeout: 20000 });
  await page.evaluate(() => { delete navigator.share; delete navigator.canShare; });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    ask.getByRole('button', { name: 'Share as image' }).click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/^echo-poll-.*\.png$/);
});

test('poll templates fill options and ask before replacing typed ones', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto('/create-poll');
  const inputs = page.locator('.option-row input');
  await page.locator('[data-template="yes-no-maybe"]').click();
  await expect(inputs).toHaveCount(3);
  await expect(inputs.nth(2)).toHaveValue('Maybe');
  await page.locator('[data-template="yes-no"]').click();
  await page.getByRole('button', { name: 'Cancel' }).click();
  await expect(inputs).toHaveCount(3);
  await page.locator('[data-template="surprise"]').click();
  await page.getByRole('button', { name: 'Replace' }).click();
  await expect(page.getByPlaceholder('What would you like to ask?')).not.toHaveValue('');
  expect(await inputs.count()).toBeGreaterThanOrEqual(2);
});

test('post content from the network renders as text, never as HTML', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  await page.evaluate(async () => {
    const store = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('post');
    const now = Date.now();
    const post = { id: 'post-xss-probe', communityId: 'c-x', authorId: 'a', authorName: 'mallory', title: 'harmless',
      content: 'see https://example.com <img src=x onerror="window.__xssFired=1">',
      createdAt: now, updatedAt: now, upvotes: 0, downvotes: 0, commentCount: 0, dataVersion: 'v5' };
    store.injectPost(post);
    store.currentPost = post;
  });
  await navigate(page, '/post/post-xss-probe');
  const body = page.locator('.post-content').first();
  await expect(body).toContainText('<img src=x');
  await expect(body.locator('a[href="https://example.com"]')).toHaveCount(1);
  await expect(body.locator('img')).toHaveCount(0);
  expect(await page.evaluate(() => !!window.__xssFired)).toBe(false);
});

test('public polls have a discussion thread people can post in', async ({ context, page }) => {
  await mockRelay(context);
  await looksHuman(context);
  await page.goto(pollPath);
  const thread = page.locator('.poll-discussion');
  await expect(thread).toBeVisible();
  await expect(thread.getByText('No comments yet. Start the conversation!')).toBeVisible();
  await page.waitForTimeout(4000); // the human gate rejects instant submissions
  await thread.locator('.pd-input').fill('Friday works for me.');
  await page.waitForTimeout(1200);
  await thread.getByRole('button', { name: 'Post comment' }).click();
  await expect(thread.locator('.pd-list')).toContainText('Friday works for me.', { timeout: 15000 });
  expect(await page.evaluate(async () => {
    const { StorageService } = await import('/src/services/storageService.ts');
    return (await StorageService.getCommentsByPost('poll-first-use-local')).length;
  })).toBe(1);
});

test('an embedded poll votes in place, without app chrome, and counts the vote once', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(`${pollPath.replace('/poll/', '/vote/')}?embed=1&theme=light`);
  const embed = page.locator('.embed-poll');
  // First visit to /vote can wait on the dev server compiling the route.
  await expect(embed.getByRole('heading', { name: 'Which day should we meet?' })).toBeVisible({ timeout: 15000 });
  expect(await page.evaluate(() => document.documentElement.classList.contains('dark'))).toBe(false);
  expect(await page.evaluate(() => localStorage.getItem('interpoll_theme_preference_v2'))).toBeNull();
  await embed.getByText('Friday evening', { exact: true }).click();
  await embed.getByRole('button', { name: 'Cast Vote' }).click();
  await expect(embed.locator('.ep-row.mine')).toContainText('Friday evening', { timeout: 20000 });
  await expect(embed.locator('.ep-total')).toHaveText('1 vote');
  await expect(page.locator('.dap, .bc-card, .dl-hop')).toHaveCount(0);
  await expect(embed.getByRole('link', { name: /Discuss on Echo/ })).toHaveAttribute('href', /\/community\/community-first-use-local\/poll\/poll-first-use-local$/);
});

test('an embedded poll that shows results early still lets you vote', async ({ context, page }) => {
  // The API shell never carries trusted counts, so results start at zero here.
  await mockRelay(context, makePoll({ showResultsBeforeVoting: true }));
  await page.goto(`${pollPath.replace('/poll/', '/vote/')}?embed=1`);
  const embed = page.locator('.embed-poll');
  // Without a Gun relay the poll loads after the Gun timeouts, via the API shell.
  await expect(embed.locator('.ep-row')).toHaveCount(2, { timeout: 15000 });
  await expect(embed.locator('.ep-total')).toHaveText('0 votes');
  await embed.getByRole('radio', { name: 'Saturday morning' }).click();
  await embed.getByRole('button', { name: 'Cast Vote' }).click();
  await expect(embed.locator('.ep-row.mine')).toContainText('Saturday morning', { timeout: 20000 });
  await expect(embed.locator('.ep-total')).toHaveText('1 vote');
  await expect(embed.getByRole('button', { name: 'Cast Vote' })).toHaveCount(0);
});

test('the results page counts your vote from its first paint and points you to the discussion', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath.replace('/poll/', '/vote/'));
  await page.getByRole('radio', { name: 'Friday evening' }).click();
  await page.getByRole('button', { name: 'Cast Vote' }).click();
  await page.waitForURL(/\/results\//, { timeout: 20000 });
  const card = page.locator('ion-card').filter({ hasText: 'Your vote was recorded.' });
  await expect(card).toBeVisible();
  // Read once, without retrying: "recorded" must never sit beside "0 votes".
  expect(await card.locator('ion-card-subtitle').innerText()).toContain('Total Votes: 1');
  await expect(card.getByRole('button', { name: 'Vote in This Poll' })).toHaveCount(0);
  await card.getByRole('button', { name: 'Discuss and share' }).click();
  await expect(page).toHaveURL(/\/community\/community-first-use-local\/poll\/poll-first-use-local$/);
});

test('opening the results link without voting keeps blind results hidden', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath.replace('/poll/', '/results/'));
  await expect(page.getByText('Results show after you vote')).toBeVisible({ timeout: 15000 });
  await expect(page.locator('.result-item')).toHaveCount(0);
  await page.getByRole('button', { name: 'Vote in This Poll' }).click();
  await expect(page.getByRole('radio', { name: 'Friday evening' })).toBeVisible();
});

test('once a poll you voted in ends, Home tells you how it turned out', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto(pollPath);
  await page.getByRole('radio', { name: 'Friday evening' }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  await expect(page.locator('.share-ask')).toBeVisible({ timeout: 20000 });
  await expect.poll(() => page.evaluate(() => localStorage.getItem('echo_vote_watch_v1'))).not.toBeNull();
  // Let a day pass: the poll's deadline is now behind us.
  const watched = await page.evaluate(() => {
    const list = JSON.parse(localStorage.getItem('echo_vote_watch_v1') || '[]');
    for (const e of list) e.expiresAt = Date.now() - 60_000;
    localStorage.setItem('echo_vote_watch_v1', JSON.stringify(list));
    return list.map(e => [e.id, e.picked]);
  });
  expect(watched).toEqual([['poll-first-use-local', ['friday']]]);
  // Stand in for the relay: the network's final count for this poll.
  await page.evaluate(async () => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const { usePollStore } = await import('/src/stores/pollStore.ts');
    const store = usePollStore(pinia);
    const poll = store.pollsMap.get('poll-first-use-local') || store.currentPoll;
    store.pollsMap.set('poll-first-use-local', { ...poll, id: 'poll-first-use-local', question: 'Which day should we meet?', options: [
      { id: 'friday', text: 'Friday evening', votes: 3, voters: [] },
      { id: 'saturday', text: 'Saturday morning', votes: 1, voters: [] },
    ], totalVotes: 4 });
  });
  await navigate(page, '/home');
  const recap = page.getByRole('region', { name: 'Results are in' });
  await expect(recap).toContainText('Which day should we meet?', { timeout: 15000 });
  // The store's background vote sync may count this device's vote on top (3/4 or 4/5).
  await expect(recap).toContainText(/Called it\. Friday evening won with (75|80)%\./);
  expect(await page.evaluate(() => Object.keys(JSON.parse(localStorage.getItem('interpoll_stickers_v1') || '{}')))).toContain('called-it');
  await recap.getByRole('button', { name: /Which day should we meet/ }).click();
  await expect(page).toHaveURL(/\/community\/community-first-use-local\/poll\/poll-first-use-local$/);
  await navigate(page, '/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  await expect(page.getByRole('region', { name: 'Results are in' })).toHaveCount(0);
});

test('the results recap can be dismissed and stays dismissed', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.setItem('echo_vote_watch_v1', JSON.stringify([{
        id: 'poll-first-use-local', communityId: 'community-first-use-local',
        question: 'Which day should we meet?', expiresAt: Date.now() - 60_000, picked: ['friday'],
      }]));
    }
  });
  await page.goto('/home');
  const recap = page.getByRole('region', { name: 'Results are in' });
  // The row shows from the local watchlist at once; the outcome fills in after.
  await expect(recap).toContainText('Which day should we meet?', { timeout: 3000 });
  // No trusted counts without a relay: it says so instead of guessing.
  await expect(recap).toContainText('It has ended. See how it turned out.', { timeout: 15000 });
  await recap.getByRole('button', { name: 'Dismiss' }).click();
  await expect(recap).toHaveCount(0);
  await page.reload();
  await expect(page.locator('.hp-root')).toBeVisible();
  await page.waitForTimeout(2000);
  await expect(page.getByRole('region', { name: 'Results are in' })).toHaveCount(0);
});

test('an embedded multiple-choice poll takes more than one pick', async ({ context, page }) => {
  await mockRelay(context, makePoll({ allowMultipleChoices: true }));
  await page.goto(`${pollPath.replace('/poll/', '/vote/')}?embed=1`);
  const embed = page.locator('.embed-poll');
  await expect(embed.getByText('You can select multiple options')).toBeVisible({ timeout: 15000 });
  const cast = embed.getByRole('button', { name: 'Cast Vote' });
  await expect(cast).toBeDisabled();
  await embed.getByRole('checkbox', { name: 'Friday evening' }).click();
  await embed.getByRole('checkbox', { name: 'Saturday morning' }).click();
  await cast.click();
  await expect(embed.locator('.ep-row.mine')).toHaveCount(2, { timeout: 20000 });
  const stored = await page.evaluate(async () => {
    const { StorageService } = await import('/src/services/storageService.ts');
    return (await StorageService.getVotesByPoll('poll-first-use-local')).at(-1)?.optionIds;
  });
  expect(stored).toEqual(['Friday evening', 'Saturday morning']);
});

test('a new poll survives a relay that never answers and opens ready to share', async ({ context, page }) => {
  test.setTimeout(120000);
  await mockRelay(context);   // the relay socket connects but never acknowledges anything
  await looksHuman(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_bit_navswap_v1', '1');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/create-community');
  await page.getByPlaceholder('programming', { exact: true }).fill('frogfacts');
  await page.getByPlaceholder('Programming', { exact: true }).fill('Frog Facts');
  await page.getByPlaceholder('What is this community about?').fill('Daily facts about frogs, voted on by people who love them.');
  await page.waitForTimeout(4200); // the human gate rejects instant submissions
  await page.getByRole('button', { name: 'Create Community' }).click();
  await page.waitForURL(/\/community\/c-frogfacts$/, { timeout: 45000 });

  await navigate(page, '/community/c-frogfacts/create-poll');
  await page.getByPlaceholder('What would you like to ask?').fill('Best frog?');
  const opts = page.locator('.option-row input');
  await opts.nth(0).fill('Tree frog');
  await opts.nth(1).fill('Poison dart frog');
  await page.waitForTimeout(4200);
  const started = Date.now();
  await page.locator('.submit-btn').first().click();
  await page.waitForURL(/\/community\/c-frogfacts\/poll\/poll-/, { timeout: 45000 });
  expect(Date.now() - started).toBeLessThan(30000);
  const live = page.locator('.share-ask--live');
  await expect(live).toContainText('Your poll is live.');
  await expect(live.getByRole('button', { name: 'Share link' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Best frog?' })).toBeVisible();
});

test('claiming a username shows progress, even when the relay never answers', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/claim-username');
  await page.getByPlaceholder('e.g. alice').fill('frogfan42');
  await page.getByRole('button', { name: 'Claim unverified username' }).click();
  await expect(page.getByRole('button', { name: 'Claiming…' })).toBeDisabled();
  await expect(page.getByText('Username claimed')).toBeVisible({ timeout: 15000 });
});

test('your own public profile opens from this device without waiting on the relay', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  const id = await page.evaluate(async () => (await (await import('/src/services/userService.ts')).UserService.getCurrentUser()).id);
  await navigate(page, `/user/${id}`);
  const header = page.locator('.profile-header');
  await expect(header).toContainText('Karma', { timeout: 3000 });
  await expect(page.getByText('No posts yet')).toHaveCount(0);
  await expect(page.getByText("Couldn't find this profile")).toHaveCount(0);
});

test("a poll re-signed with someone else's key under the author's name is not shown", async ({ context, page }) => {
  // Same scheme as CryptoService: sign(data) = schnorr(sha256hex(data)), data = sha256hex(JSON).
  const hash = text => bytesToHex(sha256(new TextEncoder().encode(text)));
  const key = () => { const sk = schnorr.utils.randomSecretKey(); return { sk, pk: bytesToHex(schnorr.getPublicKey(sk)) }; };
  const alice = key(); const mallory = key();
  const signAs = (k, poll) => bytesToHex(schnorr.sign(hexToBytes(hash(hash(JSON.stringify({
    question: poll.question, communityId: poll.communityId, timestamp: poll.createdAt, voteTrustPolicy: null })))), k.sk));
  const base = makePoll({ authorId: alice.pk, question: 'Which day should we meet?' });
  // Sanity: Alice signing her own poll is shown.
  const genuine = { ...base, authorPubkey: alice.pk, contentSignature: signAs(alice, base) };
  await mockRelay(context, genuine);
  await page.goto(pollPath);
  await expect(page.getByRole('heading', { name: 'Which day should we meet?' })).toBeVisible({ timeout: 15000 });

  // Mallory rewrites it and signs with her own key, keeping Alice's id and name.
  const forgedBase = { ...base, question: 'Alice says: vote for Mallory' };
  const forged = { ...forgedBase, authorPubkey: mallory.pk, contentSignature: signAs(mallory, forgedBase) };
  await context.unrouteAll({ behavior: 'ignoreErrors' });
  await mockRelay(context, forged);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await expect(page.getByText('This poll was changed by someone other than its author, so Echo hid it.')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Alice says: vote for Mallory')).toHaveCount(0);
  // Nor will it render inside someone else's site.
  await page.goto(`${pollPath.replace('/poll/', '/vote/')}?embed=1`);
  await expect(page.getByText('This poll was changed by someone other than its author, so Echo hid it.')).toBeVisible({ timeout: 15000 });
  await expect(page.getByText('Alice says: vote for Mallory')).toHaveCount(0);
});

test('an ended poll offers a follow-up question in the same space', async ({ context, page }) => {
  await mockRelay(context, makePoll({ expiresAt: Date.now() - 60_000 }));
  await page.goto(pollPath);
  const card = page.locator('.share-ask--ended');
  await expect(card).toContainText("This one's settled.", { timeout: 15000 });
  await card.getByRole('button', { name: 'Ask a follow-up' }).click();
  await expect(page).toHaveURL(/\/community\/community-first-use-local\/create-poll/);
  await expect(page.getByPlaceholder('What would you like to ask?')).toHaveValue('Follow-up: Which day should we meet?');
  await expect(page.locator('textarea').first()).toHaveValue(/\/community\/community-first-use-local\/poll\/poll-first-use-local/);
});

test('after voting, Echo reacts to where the vote landed', async ({ context, page }) => {
  await mockRelay(context, makePoll({ options: [
    { id: 'friday', text: 'Friday evening', votes: 7, voters: [] },
    { id: 'saturday', text: 'Saturday morning', votes: 2, voters: [] },
  ], totalVotes: 9, showResultsBeforeVoting: true }));
  await page.goto(pollPath);
  await page.getByRole('radio', { name: 'Friday evening' }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  await expect(page.locator('.share-ask__take')).toHaveText("You're with the majority (80%).", { timeout: 20000 });
});

test('leaving a page does not wipe the comment thread of the page underneath it', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  const result = await page.evaluate(async () => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const { useCommentStore } = await import('/src/stores/commentStore.ts');
    const store = useCommentStore(pinia);
    await store.loadCommentsForPost('post-a');
    store.releaseThread('poll-b');          // another page leaving must not clear post-a
    const keptActive = store.activePostId;
    await store.ensureThread('poll-b');      // a page coming back reclaims its own thread
    return { keptActive, nowActive: store.activePostId };
  });
  expect(result).toEqual({ keptActive: 'post-a', nowActive: 'poll-b' });
});

test('a vote receipt verifies itself against the local chain, without a button press', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath);
  await page.getByText('Friday evening', { exact: true }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  const receipt = page.locator('.vote-receipt-details');
  await expect(receipt).toBeVisible({ timeout: 20000 });
  await receipt.locator('summary').click();
  await expect(receipt.locator('.rv-status-indicator')).toHaveText('CHAIN VERIFIED', { timeout: 10000 });
  await expect(receipt.locator('.rv-sig-badge')).toContainText('Schnorr ✓');
});

test('the chain explorer makes rewritten history visible', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto(pollPath);
  await page.getByText('Friday evening', { exact: true }).click();
  await page.getByRole('button', { name: 'Submit Vote', exact: true }).click();
  await expect(page.locator('.vote-receipt-details')).toBeVisible({ timeout: 20000 });
  await navigate(page, '/chain-explorer');
  await expect(page.getByText('Schnorr Verified').first()).toBeVisible();
  await expect(page.locator('.chain-break')).toHaveCount(0);
  // Tamper with the vote block's contents after it was hashed and signed.
  await page.evaluate(async () => {
    const pinia = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia;
    const { useChainStore } = await import('/src/stores/chainStore.ts');
    const store = useChainStore(pinia);
    const last = store.blocks[store.blocks.length - 1];
    store.blocks.splice(store.blocks.length - 1, 1, { ...last, timestamp: last.timestamp + 1 });
  });
  await expect(page.locator('.chain-break')).toHaveText('Contents altered');
});

test('sharing a link into Echo starts a poll from it', async ({ context, page }) => {
  await mockRelay(context);
  await page.goto('/create-poll?title=' + encodeURIComponent('Council votes on bike lanes') + '&text=' + encodeURIComponent('Coverage https://news.example/lanes'));
  await expect(page.getByPlaceholder('What would you like to ask?')).toHaveValue('Council votes on bike lanes');
  await expect(page.getByPlaceholder('Add more context to your poll…')).toHaveValue('Coverage\n\nhttps://news.example/lanes');
});

test('a public community can be shared', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  await page.evaluate(() => {
    const communities = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('community');
    communities.communities = [{ id: 'c-share-qa', name: 'shareqa', displayName: 'Share QA', description: 'x', creatorId: 'qa',
      createdAt: Date.now(), memberCount: 2, rules: [], dataVersion: 'v5' }];
  });
  await navigate(page, '/community/c-share-qa');
  await page.evaluate(() => { delete navigator.share; });
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.locator('.community-share-btn').click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toMatch(/\/community\/c-share-qa$/);
});

test('a public space can be joined and left again', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  await page.evaluate(() => {
    const communities = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('community');
    communities.communities = [{ id: 'c-leave-qa', name: 'leaveqa', displayName: 'Leave QA', description: 'x', creatorId: 'qa',
      createdAt: Date.now(), memberCount: 5, rules: [], dataVersion: 'v5' }];
  });
  await navigate(page, '/community/c-leave-qa');
  const joined = () => page.evaluate(() => JSON.parse(localStorage.getItem('joined-communities') || '[]'));
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  // Joined at once: the member counter syncs in the background.
  await expect(page.getByRole('button', { name: 'Joined', exact: true })).toBeVisible({ timeout: 3000 });
  expect(await joined()).toContain('c-leave-qa');

  await page.getByRole('button', { name: 'Joined', exact: true }).click();
  const dialog = page.getByRole('alertdialog');
  await expect(dialog).toContainText('Leave Leave QA?');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  expect(await joined()).toContain('c-leave-qa');

  await page.getByRole('button', { name: 'Joined', exact: true }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Leave' }).click();
  await expect(page.getByText('You left Leave QA.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Join', exact: true })).toBeVisible();
  expect(await joined()).not.toContain('c-leave-qa');
});

test('the feed-filter prompt stays on Home and never covers a page the person moved to', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_bit_navswap_v1', '1');
  });
  await page.goto('/home');
  await expect(page.locator('.hp-root')).toBeVisible();
  await navigate(page, '/search');
  await page.waitForTimeout(3000);
  await expect(page.getByText('Want Home to feel a little calmer?')).toHaveCount(0);
});

test('clearing all data warns about losing the identity when no recovery phrase was saved', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_moderation_onboarding_complete', 'skipped');
    localStorage.setItem('identity-marker', 'still-here');
  });
  await page.goto('/settings');
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Clear All Data' }).click();
  const alert = page.locator('ion-alert');
  await expect(alert).toContainText("You haven't saved your recovery phrase");
  await alert.getByRole('button', { name: 'Back up first' }).click();
  await expect(alert).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('identity-marker'))).toBe('still-here');

  await page.evaluate(() => localStorage.setItem('interpoll_phrase_saved', 'true'));
  await page.getByRole('button', { name: 'Data', exact: true }).click();
  await page.getByRole('button', { name: 'Clear All Data' }).click();
  await expect(page.locator('ion-alert')).toContainText('This cannot be undone!');
  await expect(page.locator('ion-alert').getByRole('button', { name: 'Back up first' })).toHaveCount(0);
});

test('a recovery phrase restores the same identity on a fresh device', async ({ browser }) => {
  const deviceA = await browser.newContext({ serviceWorkers: 'block' });
  await mockRelay(deviceA);
  const a = await deviceA.newPage();
  await a.goto('/onboarding');
  const original = await a.evaluate(async () => {
    const { KeyService } = await import('/src/services/keyService.ts');
    return { phrase: (await KeyService.exportMnemonic()).trim(), pub: await KeyService.getPublicKeyHex() };
  });
  await deviceA.close();

  const deviceB = await browser.newContext({ serviceWorkers: 'block' });
  await mockRelay(deviceB);
  const b = await deviceB.newPage();
  await b.goto('/onboarding');
  const pubOf = () => b.evaluate(async () => (await import('/src/services/keyService.ts')).KeyService.getPublicKeyHex());
  expect(await pubOf()).not.toBe(original.pub);
  await b.getByRole('button', { name: 'I already have a recovery phrase' }).click();
  await b.locator('.bs-restore textarea, .bs-restore input').first().fill(original.phrase);
  await b.getByRole('button', { name: 'Restore identity' }).click();
  await expect.poll(pubOf, { timeout: 15000 }).toBe(original.pub);
  await deviceB.close();
});

test('leaving Home closes an open feed-filter prompt without answering it', async ({ context, page }) => {
  await mockRelay(context);
  await context.addInitScript(() => {
    localStorage.setItem('interpoll_onboarding_complete', 'true');
    localStorage.setItem('interpoll_bit_tour_v1', 'done');
    localStorage.setItem('interpoll_bit_navswap_v1', '1');
  });
  await page.goto('/home');
  await expect(page.getByText('Want Home to feel a little calmer?')).toBeVisible({ timeout: 10000 });
  await navigate(page, '/search');
  await expect(page.getByText('Want Home to feel a little calmer?')).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem('interpoll_moderation_onboarding_complete'))).toBeNull();
});
