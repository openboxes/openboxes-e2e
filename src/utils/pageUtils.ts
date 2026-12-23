import { expect, Locator, Page } from '@playwright/test';

export const pageContainsValues = async (
  page: Page,
  values: string[]
): Promise<boolean> => {
  await page.waitForLoadState();
  const text = await page.locator('body').innerText();
  return values.every((value) => text.includes(value));
};

// Some fields only commit their typed value on blur, so a plain .fill() leaves
// the rest of the form unaware anything changed (e.g. a Save button relying on
// it stays disabled) - type the value for real and fire a genuine blur,
// retrying the whole sequence if it doesn't stick. blurTarget is a click
// target to blur onto; avoid Tab, since it can move focus onto another
// interactive control instead of just blurring this one.
export async function fillAndBlur(
  page: Page,
  input: Locator,
  value: number,
  blurTarget: Locator
) {
  const valueAsString = value.toString();
  await expect(async () => {
    await input.click();
    await page.keyboard.press('ControlOrMeta+A');
    await input.pressSequentially(valueAsString, { delay: 100 });
    await blurTarget.click({ position: { x: 10, y: 10 } });
    await expect(input).toHaveValue(valueAsString, { timeout: 2000 });
  }).toPass({ timeout: 20000 });
}
