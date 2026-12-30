import { test, expect } from '@playwright/test';
import { waitForAppReady, clearAllStorage } from './fixtures';

test.describe('Print Modal', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await clearAllStorage(page);
    await page.reload();
    await waitForAppReady(page);
  });

  test('print button exists in header', async ({ page }) => {
    // Find the print button
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await expect(printButton).toBeVisible();
  });

  test('clicking print button opens modal', async ({ page }) => {
    // Find and click the print button
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await expect(printButton).toBeVisible();

    // Click the button
    await printButton.click();

    // Wait for modal to appear
    const modalTitle = page.locator('text=Print Layout');
    await expect(modalTitle).toBeVisible();
  });

  test('print modal has settings panel', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Check for settings elements (use heading role to be specific)
    await expect(page.getByRole('heading', { name: 'Layers' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Options' })).toBeVisible();
    // Checkboxes are role="checkbox" with aria-label, not actual inputs
    await expect(page.getByRole('checkbox', { name: 'Label' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'Category color' })).toBeVisible();
  });

  test('print modal has preview panel', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Check for preview content
    const preview = page.locator('.print-preview');
    await expect(preview).toBeVisible();
  });

  test('print modal can be closed with cancel button', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Click cancel
    await page.locator('button:has-text("Cancel")').click();

    // Modal should be gone
    await expect(page.locator('h2:has-text("Print Layout")')).not.toBeVisible();
  });

  test('print modal can be closed with escape key', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Press escape
    await page.keyboard.press('Escape');

    // Modal should be gone
    await expect(page.locator('h2:has-text("Print Layout")')).not.toBeVisible();
  });

  test('print modal can be closed by clicking overlay', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Click on the overlay (outside the modal content)
    await page.getByTestId('dialog-overlay').click({ position: { x: 10, y: 10 } });

    // Modal should be gone
    await expect(page.locator('h2:has-text("Print Layout")')).not.toBeVisible();
  });

  test('layer checkboxes can be toggled', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Find layer checkbox (Layer 1 should exist by default)
    // Checkboxes are role="checkbox" with aria-label="Select Layer 1"
    const layerCheckbox = page.getByRole('checkbox', { name: /select layer 1/i });

    // Should be checked by default
    await expect(layerCheckbox).toHaveAttribute('aria-checked', 'true');

    // Uncheck it
    await layerCheckbox.click();
    await expect(layerCheckbox).toHaveAttribute('aria-checked', 'false');

    // Check it again
    await layerCheckbox.click();
    await expect(layerCheckbox).toHaveAttribute('aria-checked', 'true');
  });

  test('display option checkboxes work', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Find "Size" checkbox and toggle it
    // Checkboxes are role="checkbox" with aria-label
    const showSizeCheckbox = page.getByRole('checkbox', { name: 'Size' });

    // Get current state
    const wasChecked = (await showSizeCheckbox.getAttribute('aria-checked')) === 'true';

    // Toggle the checkbox
    await showSizeCheckbox.click();

    // Verify it changed
    if (wasChecked) {
      await expect(showSizeCheckbox).toHaveAttribute('aria-checked', 'false');
    } else {
      await expect(showSizeCheckbox).toHaveAttribute('aria-checked', 'true');
    }
  });

  test('print portal exists in DOM', async ({ page }) => {
    // Check that print portal is rendered
    const printPortal = page.locator('.print-portal');
    await expect(printPortal).toBeAttached();

    // It should be hidden on screen
    await expect(printPortal).toHaveClass(/hidden/);
  });

  test('bin list checkbox exists in modal', async ({ page }) => {
    // Open the modal
    const printButton = page.locator('button[aria-label="Print the paper plan"]');
    await printButton.click();

    // Wait for modal
    await expect(page.locator('h2:has-text("Print Layout")')).toBeVisible();

    // Check that bin list checkbox exists (default is unchecked per settings.ts)
    // Checkboxes are role="checkbox" with aria-label
    const binListCheckbox = page.getByRole('checkbox', { name: 'Bin list' });
    await expect(binListCheckbox).toBeVisible();

    // Toggle it on
    await binListCheckbox.click();
    await expect(binListCheckbox).toHaveAttribute('aria-checked', 'true');

    // Toggle it back off
    await binListCheckbox.click();
    await expect(binListCheckbox).toHaveAttribute('aria-checked', 'false');
  });
});
