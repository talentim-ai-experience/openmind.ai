import { test, expect } from '@playwright/test';
test('keeps context in memory and clears it on refresh without losing the session', async ({
  page,
}) => {
  const user = {
    id: '7aa47f64-c345-40d6-8620-46d33d73b501',
    email: 'reader@example.test',
    fullName: 'Test Reader',
  };
  const turns: Array<{ messages: Array<{ role: string; content: string }> }> =
    [];
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { user } }),
  );
  await page.route('**/api/chat/messages', async (route) => {
    turns.push(route.request().postDataJSON());
    await route.fulfill({
      json: { answer: 'A fresh perspective, one step at a time.' },
    });
  });
  await page.goto('/');
  await expect(
    page.getByRole('heading', { name: 'Make room for a new perspective.' }),
  ).toBeVisible();
  const composer = page.getByRole('textbox', { name: 'Message OpenMind' });
  const initialHeight = (await composer.boundingBox())!.height;
  await composer.fill('First line\nSecond line\nThird line');
  await expect
    .poll(async () => (await composer.boundingBox())!.height)
    .toBeGreaterThan(initialHeight);
  await composer.fill('');
  await expect
    .poll(async () => (await composer.boundingBox())!.height)
    .toBe(initialHeight);
  await page.getByRole('textbox').fill('Help me think this through');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(
    page.getByText('A fresh perspective, one step at a time.'),
  ).toBeVisible();
  const helpful = page.getByRole('button', {
    name: 'Helpful response',
    exact: true,
  });
  const unhelpful = page.getByRole('button', {
    name: 'Unhelpful response',
    exact: true,
  });
  const copy = page.getByRole('button', { name: 'Copy response' });
  await expect(helpful).toHaveAttribute('aria-pressed', 'false');
  await expect(unhelpful).toHaveAttribute('aria-pressed', 'false');
  await composer.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(copy).toBeFocused();
  await expect(page.locator('.message-copy-hint')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.message-copy-hint')).toHaveCount(0);
  await page.keyboard.press('Shift+Tab');
  await expect(unhelpful).toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(helpful).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(helpful).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Tab');
  await expect(unhelpful).toBeFocused();
  await page.keyboard.press('Space');
  await expect(helpful).toHaveAttribute('aria-pressed', 'false');
  await expect(unhelpful).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Challenge response' }).click();
  await expect(composer).toHaveValue(
    '> A fresh perspective, one step at a time.\n\nWhat evidence supports this claim?',
  );
  await expect(composer).toBeFocused();
  await page.getByRole('textbox').fill('What should I consider next?');
  await page.getByRole('textbox').press('Enter');
  await expect.poll(() => turns.length).toBe(2);
  expect(turns[1].messages).toHaveLength(3);
  expect(turns[1].messages[0].content).toBe('Help me think this through');
  expect(
    await page.evaluate(() => ({
      local: { ...localStorage },
      session: { ...sessionStorage },
    })),
  ).toEqual({ local: {}, session: {} });
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Make room for a new perspective.' }),
  ).toBeVisible();
  await expect(page.getByText('Help me think this through')).toHaveCount(0);
  await expect(helpful).toHaveCount(0);
  await expect(unhelpful).toHaveCount(0);
  await expect(page.getByLabel('Your account')).toBeVisible();
  await expect(page.locator('body')).toHaveJSProperty(
    'scrollWidth',
    await page.locator('body').evaluate((el) => el.clientWidth),
  );
  await page.screenshot({
    path: `test-results/chat-${test.info().project.name}.png`,
    fullPage: true,
  });
});
test('shows recoverable errors and renders untrusted assistant markup as text', async ({
  page,
}) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: { user: { id: 'user', email: 'reader@example.test' } },
    }),
  );
  let attempts = 0;
  await page.route('**/api/chat/messages', (route) => {
    attempts++;
    return attempts === 1
      ? route.fulfill({ status: 503, json: { message: 'Unavailable' } })
      : route.fulfill({
          json: { answer: '<img src=x onerror=alert(1)> **Helpful**' },
        });
  });
  await page.goto('/');
  await page.getByRole('textbox').fill('Question');
  await page.getByRole('textbox').press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByText('Helpful', { exact: true })).toBeVisible();
  await expect(page.locator('article img')).toHaveCount(0);
  await expect(page.getByText('Question', { exact: true })).toHaveCount(1);
});
test('copies assistant text with the keyboard', async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { copiedText: string }).copiedText = text;
        },
      },
    });
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: { user: { id: 'user', email: 'reader@example.test' } },
    }),
  );
  await page.route('**/api/chat/messages', (route) =>
    route.fulfill({ json: { answer: '**A thoughtful answer**' } }),
  );
  await page.goto('/');
  await page.getByRole('textbox').fill('Question');
  await page.getByRole('textbox').press('Enter');
  const copy = page.getByRole('button', { name: 'Copy response' });
  await expect(copy).toHaveCount(1);
  expect(await page.evaluate(() => 'copiedText' in window)).toBe(false);
  await expect(
    page
      .locator('.message-user')
      .getByRole('button', { name: 'Copy response' }),
  ).toHaveCount(0);
  await copy.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { copiedText: string }).copiedText,
      ),
    )
    .toBe('**A thoughtful answer**');
  await expect(copy).toBeVisible({ timeout: 5000 });
  await page.keyboard.press('Space');
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
});
test('keeps copy feedback usable at laptop and narrow widths with larger text', async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: async () => {} },
    });
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: { user: { id: 'user', email: 'reader@example.test' } },
    }),
  );
  await page.route('**/api/chat/messages', (route) =>
    route.fulfill({ json: { answer: 'A synthetic response.' } }),
  );
  await page.goto('/');
  await page
    .getByRole('textbox', { name: 'Message OpenMind' })
    .fill('Question');
  await page.getByRole('button', { name: 'Send message' }).click();
  const copy = page.getByRole('button', { name: 'Copy response' });
  await expect(copy).toBeVisible();
  for (const width of [1280, 320]) {
    await page.setViewportSize({ width, height: 900 });
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
    });
    await page.getByRole('textbox', { name: 'Message OpenMind' }).focus();
    await page.keyboard.press('Shift+Tab');
    await expect(copy).toBeFocused();
    await expect(page.locator('.message-copy-hint')).toBeVisible();
    await page.keyboard.press('Enter');
    const copied = page.getByRole('button', { name: 'Copied' });
    await expect(copied).toBeVisible();
    const box = await copied.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(width);
    await expect(page.locator('body')).toHaveJSProperty(
      'scrollWidth',
      await page.locator('body').evaluate((element) => element.clientWidth),
    );
    await expect(copy).toBeVisible({ timeout: 5000 });
  }
});
test('keeps the copy button under the pointer when its hint appears', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 900 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async (text: string) => {
          (window as unknown as { copiedText: string }).copiedText = text;
        },
      },
    });
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: { user: { id: 'user', email: 'reader@example.test' } },
    }),
  );
  await page.route('**/api/chat/messages', (route) =>
    route.fulfill({ json: { answer: 'A synthetic response.' } }),
  );
  await page.goto('/');
  await page.evaluate(() => {
    document.documentElement.style.fontSize = '24px';
  });
  await page
    .getByRole('textbox', { name: 'Message OpenMind' })
    .fill('Question');
  await page.getByRole('button', { name: 'Send message' }).click();
  const copy = page.getByRole('button', { name: 'Copy response' });
  await expect(copy).toBeVisible();
  const before = await copy.boundingBox();
  expect(before).not.toBeNull();
  await page.mouse.move(
    before!.x + before!.width / 2,
    before!.y + before!.height / 2,
  );
  await expect(page.locator('.message-copy-hint')).toBeVisible();
  for (let frame = 0; frame < 8; frame++) {
    await page.evaluate(() => new Promise(requestAnimationFrame));
    expect(await copy.boundingBox()).toEqual(before);
  }
  await page.mouse.click(
    before!.x + before!.width / 2,
    before!.y + before!.height / 2,
  );
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(
    await page.evaluate(
      () => (window as unknown as { copiedText: string }).copiedText,
    ),
  ).toBe('A synthetic response.');
});
test('keeps the clipboard error readable and allows retry', async ({
  page,
}) => {
  await page.addInitScript(() => {
    let attempts = 0;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: {
        writeText: async () => {
          if (++attempts === 1) throw new Error('Clipboard unavailable');
        },
      },
    });
  });
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: { user: { id: 'user', email: 'reader@example.test' } },
    }),
  );
  await page.route('**/api/chat/messages', (route) =>
    route.fulfill({ json: { answer: 'A synthetic response.' } }),
  );
  await page.goto('/');
  await page
    .getByRole('textbox', { name: 'Message OpenMind' })
    .fill('Question');
  await page.getByRole('button', { name: 'Send message' }).click();
  const copy = page.getByRole('button', { name: 'Copy response' });
  await copy.focus();
  await expect(page.locator('.message-copy-hint')).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(
    page
      .getByRole('status')
      .filter({ hasText: 'Could not copy message. Please try again.' }),
  ).toBeVisible();
  await expect(page.locator('.message-copy-hint')).toHaveCount(0);
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
});
test('renders registration, validates the password and returns to sign-in', async ({
  page,
}) => {
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({ json: { user: null } }),
  );
  await page.goto('/');
  await page
    .getByRole('button', { name: 'New here? Create an account' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Create your account' }),
  ).toBeVisible();
  const name = page.getByLabel('Full name', { exact: true });
  await expect(name).toHaveAttribute('autocomplete', 'name');
  await name.fill('Test Reader');
  expect(
    await page
      .getByLabel('Password', { exact: true })
      .getAttribute('minlength'),
  ).toBe('8');
  await expect(page.getByText('Use at least 8 characters.')).toBeVisible();
  await page.getByLabel('Email address').fill('reader@example.test');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('1234567');
  expect(
    await password.evaluate(
      (input) => (input as HTMLInputElement).validity.tooShort,
    ),
  ).toBe(true);
  await password.fill('testpass');
  await page.route('**/api/auth/signup', (route) =>
    route.fulfill({
      status: 400,
      json: { message: 'Registration unavailable' },
    }),
  );
  const request = page.waitForRequest('**/api/auth/signup');
  await page
    .getByRole('button', { name: 'Create account', exact: true })
    .click();
  expect((await request).postDataJSON()).toEqual({
    fullName: 'Test Reader',
    email: 'reader@example.test',
    password: 'testpass',
  });
  await expect(page.getByRole('alert')).toBeVisible();
  await page
    .getByRole('button', { name: 'Already have an account? Sign in' })
    .click();
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible();
});

test('logs out and unmounts the ephemeral chat', async ({ page }) => {
  let authenticated = true;
  await page.route('**/api/auth/session', (route) =>
    route.fulfill({
      json: {
        user: authenticated
          ? { id: 'user', email: 'reader@example.test' }
          : null,
      },
    }),
  );
  await page.route('**/api/auth/logout', (route) => {
    authenticated = false;
    return route.fulfill({ json: { ok: true } });
  });
  await page.goto('/');
  await page.getByRole('textbox').fill('A temporary draft');
  await page.getByLabel('Your account').click();
  await page.getByRole('button', { name: 'Log out' }).click();
  await expect(
    page.getByRole('heading', { name: 'Welcome back' }),
  ).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: 'Message OpenMind' }),
  ).toHaveCount(0);
});
