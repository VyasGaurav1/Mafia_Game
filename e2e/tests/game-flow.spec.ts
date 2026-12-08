import { test, expect, type Page } from '@playwright/test';

async function createTable(page: Page) {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create room' }).click();
  const form = page.getByRole('dialog');
  await form.getByPlaceholder('Display name').fill('Morgan');
  await form.getByRole('button', { name: 'Create room' }).click();
  await expect(page).toHaveURL(/\/lobby\/[A-Z0-9]{6}$/);
  return page.url().slice(-6);
}

test('rules, invalid invites, and mobile layout', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'How to play' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.getByRole('button', { name:'Got it' }).click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await page.goto('/join/bad');
  await expect(page.getByRole('heading', { name:'Check your invite.' })).toBeVisible();
});

test('two people join, refresh and keep their seats', async ({ page, browser }) => {
  const code = await createTable(page);
  const guest = await browser.newContext();
  try {
    const second = await guest.newPage();
    await second.goto(new URL('/join/' + code, page.url()).href);
    await second.getByPlaceholder('Display name').fill('Riley');
    await second.getByRole('button', { name:'Join room' }).click();
    await expect(second).toHaveURL(/\/lobby\//);
    await expect(page.getByText('Riley', {exact:true}).first()).toBeVisible();
    await second.reload({waitUntil:'domcontentloaded'});
    await expect(second.getByText('Morgan', {exact:true}).first()).toBeVisible();
    expect(await second.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  } finally { await guest.close(); }
});

test('fullscreen enters and exits, or explains standalone play', async ({page}) => {
  await page.goto('/');
  await page.getByRole('button',{name:'Enter fullscreen'}).click();
  const help = page.getByRole('dialog',{name:'Fullscreen options'});
  const exit = page.getByRole('button',{name:'Exit fullscreen'});
  await expect(help.or(exit)).toBeVisible();
  if (await help.isVisible()) await help.getByRole('button',{name:'Got it'}).click();
  else await exit.click();
  await expect(page.getByRole('button',{name:'Enter fullscreen'})).toBeVisible();
});

test('five players play the first night, discuss, vote and rematch', async ({page, browser}, info) => {
  test.skip(info.project.name !== 'chromium', 'Full multi-client match runs once.');
  test.setTimeout(150000);
  const code = await createTable(page);
  const contexts = await Promise.all(Array.from({length:5}, () => browser.newContext()));
  const names = ['Morgan', 'Rowan', 'Riley', 'Jordan', 'Charlie'];
  const guests = await Promise.all(contexts.slice(0,4).map(context => context.newPage()));
  const observer = await contexts[4].newPage();
  const table = [page, ...guests];
  try {
    await Promise.all(guests.map(async (guest, index) => {
      await guest.goto(new URL('/join/' + code, page.url()).href);
      await guest.getByPlaceholder('Display name').fill(names[index+1]);
      await guest.getByRole('button', { name:'Join room' }).click();
      await expect(guest).toHaveURL(/\/lobby\//);
    }));
    await page.getByRole('button', {name:'Start game'}).click();
    const roles = await Promise.all(table.map(async seat => {
      const card = seat.getByRole('dialog',{name:'Your private role card'});
      await expect(card.getByRole('heading', {name:'Your role card'})).toBeVisible();
      await expect(card.getByText('How you win', {exact:true})).toHaveCount(0);
      await card.getByRole('button', {name:'Reveal my role'}).click();
      await expect(card.getByText('How you win', {exact:true})).toBeVisible();
      const role = await card.getByRole('heading').innerText();
      await expect(card.getByRole('heading')).toBeFocused();
      await expect.poll(() => card.locator('img').evaluate(img => img.complete && img.naturalWidth > 0)).toBeTruthy();
      await card.getByRole('button',{name:'Close role card'}).click();
      return role;
    }));
    const mafia = roles.indexOf('Mafia');
    const doctor = roles.indexOf('Doctor');
    const detective = roles.indexOf('Detective');
    expect([mafia,doctor,detective]).not.toContain(-1);
    await observer.goto(new URL('/join/' + code, page.url()).href);
    await observer.getByPlaceholder('Display name').fill('Morgan');
    await observer.getByRole('button', {name:'Join room'}).click();
    await expect(observer).toHaveURL(/\/game\//);
    await expect(page.getByText('Morgan (2)', {exact:true})).toBeVisible();
    async function choose(actor: number, target: number, confirm: string, dialogName = 'Your private night action') {
      const seat = table[actor];
      const dialog = seat.getByRole('dialog', {name:dialogName});
      await dialog.getByRole('radio',{name:new RegExp(names[target])}).check({timeout:25000});
      await dialog.getByRole('button',{name:confirm,exact:true}).click();
    }
    const mafiaPrompt = table[mafia].getByRole('dialog',{name:'Your private night action'});
    await expect(mafiaPrompt).toBeVisible({timeout:25000});
    await expect(mafiaPrompt.getByRole('timer')).toBeVisible();
    await mafiaPrompt.getByRole('radio',{name:new RegExp(names[detective])}).check();
    await mafiaPrompt.getByRole('button',{name:'Back to table'}).click();
    await expect(mafiaPrompt).toHaveCount(0);
    await table[mafia].getByRole('button',{name:'Open my night action'}).click();
    await expect(mafiaPrompt.getByRole('radio',{name:new RegExp(names[detective])})).toBeChecked();
    await choose(mafia, detective, 'Confirm target');
    await table[doctor].setViewportSize({ width: 390, height: 664 });
    await table[doctor].reload({waitUntil:'domcontentloaded'});
    const doctorPrompt = table[doctor].getByRole('dialog',{name:'Your private night action'});
    await expect(doctorPrompt).toBeVisible();
    expect(await doctorPrompt.evaluate(element => element.getBoundingClientRect().width < innerWidth)).toBeTruthy();
    await choose(doctor, detective, 'Protect player');
    await choose(detective, mafia, 'Investigate player');
    await expect(page.locator('[data-phase="DAY_DISCUSSION"]')).toBeVisible();
    const dawn = page.getByRole('dialog',{name:'Dawn report'});
    await expect(dawn.getByRole('heading',{name:'Everyone survived the night.'})).toBeVisible();
    await Promise.all(table.map(seat => seat.getByRole('dialog',{name:'Dawn report'})
      .getByRole('button',{name:'Back to table'}).click()));
    await page.getByRole('textbox',{name:'Message the town'}).fill('Everyone arrived at dawn.');
    await page.getByRole('button',{name:'Send message'}).click();
    await expect(table[1].getByRole('log').getByText('Everyone arrived at dawn.')).toBeVisible();
    await page.getByText('Call an early vote',{exact:true}).click();
    await page.locator('#nominee').selectOption({index:1});
    await page.getByRole('button',{name:'Call vote'}).click();
    await expect(observer.locator('[data-phase="VOTING"]')).toBeVisible();
    await expect(observer.getByRole('button',{name:'Cast vote',exact:true})).toHaveCount(0);
    await Promise.all(table.map(async (seat, index) => {
      if (index === mafia || index === detective) {
        await seat.getByRole('radio',{name:/Skip elimination/}).check();
        await seat.getByRole('button',{name:'Cast vote',exact:true}).click();
      } else {
        const target = index === doctor ? detective : mafia;
        await choose(index, target, 'Cast vote', 'Town ballot');
      }
    }));
    for (const seat of [table[doctor], table[mafia], observer]) {
      const verdict = seat.getByRole('dialog', {name:'Ballot result'});
      await expect(verdict.getByRole('heading',{name:`${names[mafia]} was eliminated.`})).toBeVisible();
      await expect(verdict.getByText('The vote was tied.', {exact:false})).toBeVisible();
      const totals = verdict.getByRole('list', {name:'Final vote totals'});
      await expect(totals.getByRole('listitem').filter({hasText: names[mafia]})).toContainText('2');
      await expect(totals.getByRole('listitem').filter({hasText: 'Skip elimination'})).toContainText('2');
    }
    await expect(page.getByRole('heading',{name:'The town wins'})).toBeVisible({timeout:20000});
    await page.getByRole('button',{name:'Return table to lobby'}).click();
    for (const seat of [...table, observer]) await expect(seat).toHaveURL(/\/lobby\//);
  } finally { await Promise.all(contexts.map(context => context.close())); }
});

test('host can fill seats with bots and reveal a role with reduced motion', async ({page}) => {
  await page.emulateMedia({reducedMotion:'reduce'});
  await createTable(page);
  const start = page.getByRole('button',{name:'Start game'});
  await expect(start).toBeDisabled();
  await page.getByRole('button',{name:'Fill seats with bots'}).click();
  await expect(page.getByText('Bot',{exact:true})).toHaveCount(4);
  await expect(page.getByText('In solo practice', {exact:false})).toBeVisible();
  await expect(start).toBeEnabled();
  await start.click();
  const card = page.getByRole('dialog',{name:'Your private role card'});
  await card.getByRole('button',{name:'Reveal my role'}).click();
  await expect(card.locator('.private-role-face')).toHaveCSS('animation-name','none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
});

test('guests can cancel matchmaking and three guests join the same lobby', async ({page,browser}, info) => {
  test.skip(info.project.name !== 'chromium', 'Multi-client matchmaking runs once.');
  await page.goto('/matchmaking');
  await page.getByPlaceholder('Display name').fill('Avery');
  await page.getByRole('button',{name:'Start search'}).click();
  await page.getByRole('button',{name:'Cancel search'}).click();
  await expect(page.getByRole('heading',{name:'Find a game.'})).toBeVisible();
  const contexts = await Promise.all([browser.newContext(),browser.newContext()]);
  try {
    const guests = await Promise.all(contexts.map(context => context.newPage()));
    for (const [i,guest] of guests.entries()) {
      await guest.goto(new URL('/matchmaking', page.url()).href);
      await guest.getByPlaceholder('Display name').fill(['Robin','Drew'][i]);
      await guest.getByRole('button',{name:'Start search'}).click();
    }
    await page.getByRole('button',{name:'Start search'}).click();
    await expect(page).toHaveURL(/\/lobby\/[A-Z0-9]{6}$/, {timeout:15000});
    for (const guest of guests) await expect(guest).toHaveURL(page.url());
  } finally { await Promise.all(contexts.map(context => context.close())); }
});
