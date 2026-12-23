import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { fillAndBlur } from '@/utils/pageUtils';
import { deleteShipment, getReceivingBinName } from '@/utils/shipmentUtils';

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
          const receivingBin = getReceivingBinName(STOCK_MOVEMENT);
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
    const receivingBin = getReceivingBinName(STOCK_MOVEMENT);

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

    await test.step('Split lines', async () => {
      await receivingPage.receivingStep.table.row(1).editButton.click();
      await receivingPage.receivingStep.editModal.isLoaded();
      await receivingPage.receivingStep.editModal.addLineButton.click();
      await fillAndBlur(
        page,
        receivingPage.receivingStep.editModal.table.row(1).receivingNowField
          .numberbox,
        5,
        receivingPage.receivingStep.editModal.modal
      );
      await receivingPage.receivingStep.editModal.table
        .row(2)
        .lotNumberField.textbox.fill('E2E-split-lot');
      await fillAndBlur(
        page,
        receivingPage.receivingStep.editModal.table.row(2).receivingNowField
          .numberbox,
        5,
        receivingPage.receivingStep.editModal.modal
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
