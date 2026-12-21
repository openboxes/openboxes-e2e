import { Locator } from '@playwright/test';

import AppConfig from '@/config/AppConfig';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { deleteShipment } from '@/utils/shipmentUtils';

test.describe('Assert bin location not clearable', () => {
  // This test splits a line inside the edit modal, whose own saveAndClose()
  // budget (30s) already eats half of the default 60s test timeout, leaving
  // little margin for the rest of the steps on a slow backend.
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
        [
          {
            productId: PRODUCT_FOUR.id,
            quantity: 10,
          },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });
    }
  );

  test.afterEach(
    async ({ stockMovementService, locationService, mainLocationService }) => {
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

  test('Assert bin location not clearable', async ({
    stockMovementShowPage,
    receivingPage,
    page,
  }) => {
    const receivingBin =
      AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;

    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Show putaway location column', async () => {
      await receivingPage.receivingStep.enableShowPutaway();
    });

    await test.step('Assert bin location cant be cleared', async () => {
      const row = receivingPage.receivingStep.table.row(1);
      await expect(row.binLocationSelect).toHaveText(receivingBin);
      await expect(row.clearBinLocationButton).toBeHidden();
    });

    // this input's onChange sometimes doesn't register a plain .fill(), so
    // the Save button never leaves its disabled state (the required qty
    // looks unset to the form) - type the value and verify it stuck,
    // retrying the whole sequence if not, same as the cycle count tables.
    async function fillQty(numberbox: Locator, value: string) {
      await expect(async () => {
        await numberbox.click();
        await page.keyboard.press('ControlOrMeta+A');
        await numberbox.pressSequentially(value, { delay: 100 });
        // A real blur (not a programmatic .blur()) is needed to commit the
        // typed value, but Tab lands focus on the next control, the bin
        // location select, opening it and injecting its "Select is
        // focused..." a11y announcement into the text content the next step
        // asserts on - click a neutral spot in the modal instead.
        await receivingPage.receivingStep.editModal.modal.click({
          position: { x: 10, y: 10 },
        });
        await expect(numberbox).toHaveValue(value, { timeout: 2000 });
      }).toPass({ timeout: 20000 });
    }

    await test.step('Split lines', async () => {
      await receivingPage.receivingStep.table.row(1).editButton.click();
      await receivingPage.receivingStep.editModal.isLoaded();
      await receivingPage.receivingStep.editModal.addLineButton.click();
      await fillQty(
        receivingPage.receivingStep.editModal.table.row(1).receivingNowField
          .numberbox,
        '5'
      );
      await receivingPage.receivingStep.editModal.table
        .row(2)
        .lotNumberField.textbox.fill('E2E-split-lot');
      await fillQty(
        receivingPage.receivingStep.editModal.table.row(2).receivingNowField
          .numberbox,
        '5'
      );
    });

    await test.step('Assert bin location field content in edit modal', async () => {
      for (const row of [1, 2]) {
        const editModalRow =
          receivingPage.receivingStep.editModal.table.row(row);
        await expect(editModalRow.binLocationSelect).toHaveText(receivingBin);
        await expect(editModalRow.clearBinLocationButton).toBeHidden();
      }
    });

    await test.step('Save split lines', async () => {
      await receivingPage.receivingStep.editModal.saveAndClose();
    });

    await test.step('Assert bin location field content after split line', async () => {
      // After a split, the table shows the replaced row (1), the changes
      // toggle row (2) and the split lines (3 and 4)
      await expect(
        receivingPage.receivingStep.table.row(1).binLocationSelect
      ).toHaveText(receivingBin);
      for (const row of [3, 4]) {
        const tableRow = receivingPage.receivingStep.table.row(row);
        await expect(tableRow.binLocationSelect).toHaveText(receivingBin);
        await expect(tableRow.clearBinLocationButton).toBeHidden();
      }
    });
  });
});
