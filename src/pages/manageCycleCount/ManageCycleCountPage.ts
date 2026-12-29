import { expect, Page } from '@playwright/test';

import { CYCLE_COUNT_URL } from '@/constants/applicationUrls';
import BasePageModel from '@/pages/BasePageModel';
import AllProductsTable from '@/pages/manageCycleCount/components/AllProductsTable';
import ToCountTable from '@/pages/manageCycleCount/components/ToCountTable';

class ManageCycleCountPage extends BasePageModel {
  allProductsTable: AllProductsTable;
  toCountTable: ToCountTable;
  toResolveTable: ToCountTable;

  constructor(page: Page) {
    super(page);
    this.allProductsTable = new AllProductsTable(page);
    this.toCountTable = new ToCountTable(page);
    this.toResolveTable = new ToCountTable(page);
  }

  async goToPage() {
    await this.page.goto(CYCLE_COUNT_URL.base);
  }

  async goToPerformCycleCount() {
    await this.page.goto(CYCLE_COUNT_URL.performCycleCount());
  }

  async isLoaded() {
    await expect(this.allProductsTab).toBeVisible();
  }

  get tabs() {
    return this.page.locator('.tabs');
  }

  // TABS
  get allProductsTab() {
    return this.tabs.getByRole('button', { name: 'All products', exact: true });
  }

  get toCountTab() {
    return this.tabs.getByRole('button', { name: 'To count', exact: true });
  }

  get toResolveTab() {
    return this.tabs.getByRole('button', { name: 'To resolve', exact: true });
  }

  // these tabs recompute candidates server-side and have been observed to
  // occasionally take longer than openTab's 45s default budget to load, even
  // with its built-in reload-and-retry
  private static readonly TAB_TIMEOUT_MS = 75000;

  async openAllProductsTab() {
    await this.openTab(
      this.allProductsTab,
      this.allProductsTable,
      ManageCycleCountPage.TAB_TIMEOUT_MS
    );
  }

  async openToCountTab() {
    await this.openTab(
      this.toCountTab,
      this.toCountTable,
      ManageCycleCountPage.TAB_TIMEOUT_MS
    );
  }

  async openToResolveTab() {
    await this.openTab(
      this.toResolveTab,
      {
        isLoaded: () => expect(this.toResolveTab).toHaveClass('active-tab'),
      },
      ManageCycleCountPage.TAB_TIMEOUT_MS
    );
  }

  // SEARCH
  get searchInput() {
    return this.page.getByPlaceholder('Search...');
  }

  get filterButton() {
    return this.page.getByRole('button', { name: 'Filter', exact: true });
  }

  async searchProduct(productName: string) {
    await this.searchInput.click();
    // select any existing text first, so pressSequentially replaces it
    // instead of appending to it
    await this.page.keyboard.press('ControlOrMeta+A');
    await this.searchInput.pressSequentially(productName, { delay: 20 });
    await expect(this.searchInput).toHaveValue(productName);
    await this.filterButton.click();
  }

  get negativeQuantityFilterGroup() {
    return this.page.locator('.filter-group', {
      has: this.page.locator('label[for="negativeQuantity"]'),
    });
  }

  get negativeQuantityCheckbox() {
    return this.negativeQuantityFilterGroup.getByRole('checkbox');
  }

  async openNegativeQuantityTooltip() {
    const trigger = this.negativeQuantityFilterGroup.locator('[data-tooltipped]');
    await trigger.hover();
    const describedBy = await trigger.getAttribute('aria-describedby');
    return this.page.locator(`#${describedBy}`);
  }

  get binLocationFilterGroup() {
    return this.page.locator('.filter-group', {
      has: this.page.locator('label[for="internalLocations"]'),
    });
  }

  get binLocationSelect() {
    return this.binLocationFilterGroup.getByTestId('custom-select-element');
  }

  get binLocationSelectDropdown() {
    return this.page.getByTestId('custom-select-dropdown-menu');
  }

  get binLocationSelectHasValue() {
    return this.binLocationSelect.locator('.filter-select-has-value');
  }

  getBinLocationOption(binLocationName: string) {
    return this.binLocationSelectDropdown
      .getByRole('listitem')
      .filter({ hasText: binLocationName });
  }

  // selects the option but doesn't submit the filter - call filterButton
  // afterwards to apply it, same as the other filters on this page
  async selectBinLocationFilter(binLocationName: string) {
    await this.binLocationSelect.click();
    await this.binLocationSelect.getByRole('textbox').fill(binLocationName);
    await this.getBinLocationOption(binLocationName).click({ timeout: 5_000 });
  }

  // ACTIONS
  get markAsToCountButton() {
    return this.page.getByRole('button', { name: 'Mark as To Count' });
  }

  get startCountButton() {
    return this.page.getByRole('button', { name: 'Start Count' });
  }

  get startResolutionButton() {
    return this.page.getByRole('button', { name: 'Start resolution' });
  }
}

export default ManageCycleCountPage;
