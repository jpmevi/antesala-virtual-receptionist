import { expect, test } from '@playwright/test';

test('a conversation fills the calendar', async ({ page, isMobile }) => {
  await page.goto('/es');
  const field = page.getByLabel('Escribe como cliente');
  const say = async (text: string) => {
    await field.fill(text);
    await field.press('Enter');
  };
  await page.getByRole('button', { name: 'Necesito una limpieza dental' }).click();
  await expect(page.getByText('¿Qué día te queda bien?')).toBeVisible();
  await say('el jueves por la mañana');
  await expect(page.getByText('¿Cuál prefieres?')).toBeVisible();
  await say('la primera');
  await say('Ana López');
  await say('5555 1234');
  await expect(page.getByText(/Tu código es AN\d{4}/)).toBeVisible();
  if (isMobile) await page.getByRole('button', { name: /^Agenda/ }).click();
  await expect(page.getByRole('region', { name: 'Agenda' }).getByText('Ana López')).toBeVisible();
});

test('two requests for one time: one is booked, one is refused', async ({ page }) => {
  await page.goto('/en');
  await page.getByRole('button', { name: 'Send both requests' }).click();
  await expect(page.getByText('Booked', { exact: true })).toHaveCount(1);
  await expect(page.getByText('Refused, the time is taken')).toHaveCount(1);
});

test('the owner moves an appointment by dragging it, takes over and changes an answer', async ({ page, isMobile }) => {
  test.skip(isMobile, 'Dragging is for a mouse or a pen. On a phone the form does the same.');
  await page.goto('/en/desk');
  await page.getByRole('button', { name: 'New appointment' }).click();
  const form = page.getByRole('dialog', { name: 'New appointment' });
  await form.getByRole('button', { name: 'Book the appointment' }).click();
  await expect(form.getByText('Write the name of the customer.')).toBeVisible();
  await form.getByLabel('Customer name').fill('Zoe Drag');
  await form.getByLabel('Phone').fill('5555 7777');
  await form.getByLabel('Day').selectOption({ index: 14 });
  const day = await form.getByLabel('Day').inputValue();
  await form.getByLabel('Time').selectOption({ label: '9:00 am' });
  await form.getByRole('button', { name: 'Book the appointment' }).click();
  await expect(form).toBeHidden();
  const heading = new Intl.DateTimeFormat('en-US', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(`${day}T12:00:00Z`));
  await expect(page.getByRole('heading', { name: heading })).toBeVisible();

  const block = page.getByRole('button', { name: /Zoe Drag/ });
  await expect(block).toContainText('9:00 am');
  const box = (await block.boundingBox())!;
  const hour = await block.evaluate((el) => (el.closest('ul') as HTMLElement).getBoundingClientRect().height / 10);
  await page.mouse.move(box.x + 20, box.y + 8);
  await page.mouse.down();
  await page.mouse.move(box.x + 20, box.y + 8 + hour, { steps: 8 });
  await page.mouse.move(box.x + 20, box.y + 8 + hour * 2, { steps: 8 });
  await page.mouse.up();
  await expect(block).toContainText('11:00 am');
  await page.reload();
  await page.getByLabel('Write as a customer').fill('I want to speak to a person');
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: 'Take over' }).click();
  await page.getByLabel('Write as the team').fill('Hello, this is Paula.');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Hello, this is Paula.').first()).toBeVisible();
  await page.getByRole('button', { name: 'Give back to the receptionist' }).click();

  await page.getByRole('button', { name: 'Information' }).click();
  await page.getByLabel('Answer 1').fill('Parking is free for two hours.');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByText('Saved', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Live' }).click();
  await page.getByLabel('Write as a customer').fill('Is there parking?');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('log').or(page.getByRole('list', { name: 'Conversation' })).getByText('Parking is free for two hours.')).toBeVisible();
});

test('no page scrolls sideways, even at 320 pixels', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/en', '/es', '/es/desk', '/en/nothing-here']) {
    await page.goto(path);
    await page.waitForTimeout(800);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), path).toBeLessThanOrEqual(0);
  }
});
