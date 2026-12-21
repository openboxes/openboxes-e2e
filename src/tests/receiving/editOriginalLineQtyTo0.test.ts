import { Locator, Page } from '@playwright/test';

import AppConfig from '@/config/AppConfig';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { getDateByOffset } from '@/utils/DateUtils';
import { deleteShipment } from '@/utils/shipmentUtils';
import UniqueIdentifier from '@/utils/UniqueIdentifier';

// this input's onChange sometimes doesn't register a plain .fill(), so the
// Save button never leaves its disabled state (or submits with a stale
// value) - type the value and verify it stuck, retrying the whole sequence
// if not, same as the cycle count tables. A real blur (not a programmatic
// .blur()) is needed to commit it, but Tab would land focus on the next
// control, a custom select, and open it - click a neutral spot instead.
async function fillEditModalQty(
  page: Page,
  modal: Locator,
  numberbox: Locator,
  value: string
) {
  await expect(async () => {
    await numberbox.click();
    await page.keyboard.press('ControlOrMeta+A');
    await numberbox.pressSequentially(value, { delay: 100 });
    await modal.click({ position: { x: 10, y: 10 } });
    await expect(numberbox).toHaveValue(value, { timeout: 2000 });
  }).toPass({ timeout: 20000 });
}

test.describe('Edit qty of original line to 0', () => {
  // This test exercises several edit-modal interactions against a 6-item
  // shipment, leaving little margin under the default 60s timeout, so a
  // brief backend slowdown is enough to time it out.
  test.describe.configure({ timeout: 90 * 1000 });

  let STOCK_MOVEMENT: StockMovementResponse;
  const uniqueIdentifier = new UniqueIdentifier();
  const lot = uniqueIdentifier.generateUniqueString('lot');

  test.beforeEach(
    async ({
      supplierLocationService,
      stockMovementService,
      productService,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      const PRODUCT_ONE = await productService.getProduct(Product.ONE);
      const PRODUCT_TWO = await productService.getProduct(Product.TWO);
      const PRODUCT_THREE = await productService.getProduct(Product.THREE);
      const PRODUCT_FOUR = await productService.getProduct(Product.FOUR);
      const PRODUCT_FIVE = await productService.getProduct(Product.FIVE);

      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          {
            productId: PRODUCT_ONE.id,
            quantity: 50,
          },
          { productId: PRODUCT_TWO.id, quantity: 100 },
          {
            productId: PRODUCT_THREE.id,
            quantity: 200,
            lotNumber: lot,
            expirationDate: getDateByOffset(new Date(), 3),
          },
          { productId: PRODUCT_THREE.id, quantity: 50 },
          { productId: PRODUCT_FOUR.id, quantity: 200 },
          { productId: PRODUCT_FIVE.id, quantity: 100 },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });
    }
  );

  test.afterEach(
    async ({
      stockMovementService,
      locationService,
      mainLocationService,
    }) => {
      await deleteShipment({
        stockMovementService,
        STOCK_MOVEMENT,
        cleanup: async () => {
          const receivingBin =
            AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
          await BinLocationUtils.deleteReceivingBin({
            locationService,
            mainLocationService,
            receivingBin,
          });
        },
      });
    }
  );

  test('Edit qty of original line to 0', async ({
    page,
    stockMovementShowPage,
    receivingPage,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Open edit modal for item with lot and move its qty to a line without lot', async () => {
      await receivingPage.receivingStep.table.row(3).editButton.click();
      await receivingPage.receivingStep.editModal.isLoaded();
      await fillEditModalQty(
        page,
        receivingPage.receivingStep.editModal.modal,
        receivingPage.receivingStep.editModal.table.row(1).receivingNowField
          .numberbox,
        '0'
      );
      await receivingPage.receivingStep.editModal.addLineButton.click();
      await fillEditModalQty(
        page,
        receivingPage.receivingStep.editModal.modal,
        receivingPage.receivingStep.editModal.table.row(2).receivingNowField
          .numberbox,
        '200'
      );
      await receivingPage.receivingStep.editModal.saveAndClose();
      await receivingPage.receivingStep.isLoaded();
    });

    // The original line received with 0 is not listed among the changes, so
    // the item with lot shows the replaced row (3), the changes toggle row (4)
    // and only the new line without lot (5).
    await test.step('Assert original line with qty 0 is not visible', async () => {
      await expect(receivingPage.receivingStep.table.rows).toHaveCount(8);
      await expect(
        receivingPage.receivingStep.table.getCellValue(3, 'Lot/SN')
      ).toContainText(lot);
      await expect(
        receivingPage.receivingStep.table.getCellValue(3, 'Receiving now')
      ).toHaveText('200');
      await expect(
        receivingPage.receivingStep.table.row(5).receivingNowField.numberbox
      ).toHaveValue('200');
      await expect(
        receivingPage.receivingStep.table.getCellValue(5, 'Lot/SN')
      ).toBeEmpty();
    });

    await test.step('Input receiving qty for item without lot', async () => {
      await receivingPage.receivingStep.table
        .row(6)
        .receivingNowField.numberbox.fill('50');
    });

    await test.step('Assert lot on check step', async () => {
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
      await expect(receivingPage.checkStep.table.rows).toHaveCount(4);
      await expect(
        receivingPage.checkStep.table.getCellValue(3, 'Receiving now')
      ).toHaveText('200');
      await expect(
        receivingPage.checkStep.table.getCellValue(3, 'Lot/SN')
      ).toBeEmpty();
      await expect(
        receivingPage.checkStep.table.getCellValue(4, 'Receiving now')
      ).toHaveText('50');
      await expect(
        receivingPage.checkStep.table.getCellValue(4, 'Lot/SN')
      ).toBeEmpty();
    });

    await test.step('Return to receiving step and assert original line is not visible', async () => {
      await receivingPage.checkStep.backToEditButton.click();
      await receivingPage.receivingStep.isLoaded();
      await expect(receivingPage.receivingStep.table.rows).toHaveCount(8);
      await expect(
        receivingPage.receivingStep.table.row(5).receivingNowField.numberbox
      ).toHaveValue('200');
      await expect(
        receivingPage.receivingStep.table.getCellValue(5, 'Lot/SN')
      ).toBeEmpty();
      await expect(
        receivingPage.receivingStep.table.row(6).receivingNowField.numberbox
      ).toHaveValue('50');
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Assert nothing was received with lot on Receipt tab', async () => {
      await stockMovementShowPage.openReceiptsTab();
      // lines with nothing received or canceled are not listed
      await expect(
        stockMovementShowPage.receiptListTable.row(1).row
      ).toBeVisible();
      await expect(
        stockMovementShowPage.receiptListTable.getRowByText(lot).row
      ).toBeHidden();
    });

    await test.step('Assert received lines on Packing list', async () => {
      await stockMovementShowPage.openPackingListTab();
      await expect(
        stockMovementShowPage.packingListTable.rows.filter({ hasText: lot })
      ).toHaveCount(0);
    });
  });
});

test.describe('Edit original line to other product in the middle of receipt', () => {
  // Same backend-slowdown margin concern as the describe block above.
  test.describe.configure({ timeout: 90 * 1000 });

  let STOCK_MOVEMENT: StockMovementResponse;

  test.beforeEach(
    async ({
      supplierLocationService,
      stockMovementService,
      productService,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      const PRODUCT_FOUR = await productService.getProduct(Product.FOUR);

      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [{ productId: PRODUCT_FOUR.id, quantity: 10 }]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });
    }
  );

  test.afterEach(
    async ({
      stockMovementService,
      locationService,
      mainLocationService,
    }) => {
      await deleteShipment({
        stockMovementService,
        STOCK_MOVEMENT,
        cleanup: async () => {
          const receivingBin =
            AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
          await BinLocationUtils.deleteReceivingBin({
            locationService,
            mainLocationService,
            receivingBin,
          });
        },
      });
    }
  );

  test('Edit qty of original line to 0 and edit product to other', async ({
    page,
    stockMovementShowPage,
    receivingPage,
    productService,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Open edit modal for item and change product of new line', async () => {
      const PRODUCT_FIVE = await productService.getProduct(Product.FIVE);
      await receivingPage.receivingStep.table.row(1).editButton.click();
      await receivingPage.receivingStep.editModal.isLoaded();
      await fillEditModalQty(
        page,
        receivingPage.receivingStep.editModal.modal,
        receivingPage.receivingStep.editModal.table.row(1).receivingNowField
          .numberbox,
        '0'
      );
      await receivingPage.receivingStep.editModal.addLineButton.click();
      await receivingPage.receivingStep.editModal.table
        .row(2)
        .clearProductSelect.click();
      await receivingPage.receivingStep.editModal.table
        .row(2)
        .getProductSelect(PRODUCT_FIVE.name);
      await fillEditModalQty(
        page,
        receivingPage.receivingStep.editModal.modal,
        receivingPage.receivingStep.editModal.table.row(2).receivingNowField
          .numberbox,
        '10'
      );
      await receivingPage.receivingStep.editModal.saveAndClose();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Assert original line is replaced by line with other product', async () => {
      const PRODUCT_FOUR = await productService.getProduct(Product.FOUR);
      const PRODUCT_FIVE = await productService.getProduct(Product.FIVE);
      await expect(receivingPage.receivingStep.table.rows).toHaveCount(3);
      await expect(
        receivingPage.receivingStep.table.getCellValue(1, 'Product')
      ).toContainText(PRODUCT_FOUR.name);
      await expect(
        receivingPage.receivingStep.table.getCellValue(1, 'Receiving now')
      ).toHaveText('10');
      await expect(
        receivingPage.receivingStep.table.getCellValue(3, 'Product')
      ).toContainText(PRODUCT_FIVE.name);
      await expect(
        receivingPage.receivingStep.table.row(3).receivingNowField.numberbox
      ).toHaveValue('10');
    });

    await test.step('Assert product name on check step', async () => {
      const PRODUCT_FIVE = await productService.getProduct(Product.FIVE);
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
      await expect(
        receivingPage.checkStep.table.getCellValue(3, 'Product')
      ).toContainText(PRODUCT_FIVE.name);
      await expect(
        receivingPage.checkStep.table.getCellValue(3, 'Receiving now')
      ).toHaveText('10');
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Assert received product on stock movement show page', async () => {
      const PRODUCT_FOUR = await productService.getProduct(Product.FOUR);
      const PRODUCT_FIVE = await productService.getProduct(Product.FIVE);
      await stockMovementShowPage.openPackingListTab();
      await expect(
        stockMovementShowPage.packingListTable.row(1).product
      ).toHaveText(PRODUCT_FOUR.name);
      await stockMovementShowPage.openReceiptsTab();
      await expect(
        stockMovementShowPage.receiptListTable.getRowByText(PRODUCT_FIVE.name)
          .quantityReceived
      ).toHaveText('10');
    });
  });
});
