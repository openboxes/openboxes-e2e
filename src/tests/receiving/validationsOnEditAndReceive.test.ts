import AppConfig from '@/config/AppConfig';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { getToday } from '@/utils/DateUtils';
import { deleteShipment } from '@/utils/shipmentUtils';

test.describe('Assert validation on try to receive not yet shipped inbound', () => {
  let STOCK_MOVEMENT: StockMovementResponse;
  const description = 'some description';
  const dateRequested = getToday();

  test.beforeEach(
    async ({
      supplierLocationService,
      stockMovementService,
      productService,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
        description,
        dateRequested,
      });

      const product = await productService.getProduct(Product.ONE);

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [{ productId: product.id, quantity: 10 }]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });
    }
  );

  test.afterEach(async ({ stockMovementService }) => {
    await deleteShipment({ stockMovementService, STOCK_MOVEMENT });
  });

  test('Assert validation on try to receive not yet shipped inbound', async ({
    stockMovementShowPage,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Rollback inbound shipment', async () => {
      await stockMovementShowPage.rollbackButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Validation on unable to receive not yet shipped inbound', async () => {
      await stockMovementShowPage.receiveButton.click();
      await expect(stockMovementShowPage.errorMessage).toBeVisible();
      await expect(stockMovementShowPage.errorMessage).toContainText(
        'Stock movement ' + STOCK_MOVEMENT.identifier + ' has not been shipped'
      );
    });
  });
});

test.describe('Validations on edit and receive inbound stock movement', () => {
  let STOCK_MOVEMENT: StockMovementResponse;
  const description = 'some description';
  const dateRequested = getToday();

  test.beforeEach(
    async ({
      supplierLocationService,
      stockMovementService,
      productService,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
        description,
        dateRequested,
      });

      const product = await productService.getProduct(Product.ONE);

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [{ productId: product.id, quantity: 10 }]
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

  test('Assert access to Edit page for partially received and received inbounds', async ({
    stockMovementShowPage,
    createInboundPage,
    receivingPage,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Display send page for shipped inbound', async () => {
      await stockMovementShowPage.editButton.click();
      await createInboundPage.sendStep.isLoaded();
      await createInboundPage.sendStep.saveAndExitButton.click();
      await stockMovementShowPage.waitForUrl();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Select all items to receive', async () => {
      await receivingPage.receivingStep.isLoaded();
      await receivingPage.receivingStep.table
        .row(1)
        .receivingNowField.numberbox.fill('5');
    });

    await test.step('Go to Check page', async () => {
      await receivingPage.nextButton.click();
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.checkStep.isLoaded();
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Validation on edit partially received inbound', async () => {
      await stockMovementShowPage.isLoaded();
      await expect(
        stockMovementShowPage.rollbackLastReceiptButton
      ).toBeVisible();
      await stockMovementShowPage.editButton.click();
      await expect(stockMovementShowPage.errorMessage).toBeVisible();
      await expect(stockMovementShowPage.errorMessage).toContainText(
        'Cannot edit received shipment'
      );
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Select all items to receive', async () => {
      await receivingPage.receivingStep.isLoaded();
      await receivingPage.receivingStep.table
        .row(1)
        .receivingNowField.numberbox.fill('5');
    });

    await test.step('Go to Check page', async () => {
      await receivingPage.nextButton.click();
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.checkStep.isLoaded();
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Validation on edit received inbound', async () => {
      await stockMovementShowPage.isLoaded();
      await expect(
        stockMovementShowPage.rollbackLastReceiptButton
      ).toBeVisible();
      await stockMovementShowPage.editButton.click();
      await expect(stockMovementShowPage.errorMessage).toBeVisible();
      await expect(stockMovementShowPage.errorMessage).toContainText(
        'Cannot edit received shipment'
      );
    });

    await test.step('Rollback shipment received in 2 receipts', async () => {
      await stockMovementShowPage.isLoaded();
      await stockMovementShowPage.rollbackLastReceiptButton.click();
      // wait for the rollback to finish, so it doesn't race with the cleanup
      await expect(
        stockMovementShowPage.rollbackReceiptInformationMessage
      ).toContainText('Successfully rolled back last receipt');
      await expect(stockMovementShowPage.statusTag).toHaveText('Receiving');
    });
  });

  test('Assert unable to receive already received inbounds', async ({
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

    await test.step('Select all items to receive', async () => {
      await receivingPage.receivingStep.isLoaded();
      await receivingPage.receivingStep.table
        .row(1)
        .receivingNowField.numberbox.fill('10');
    });

    await test.step('Go to Check page', async () => {
      await receivingPage.nextButton.click();
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.checkStep.isLoaded();
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
      // the receipt is committed asynchronously; clicking Receive again
      // before the status settles opens the wizard instead of the error
      await expect(stockMovementShowPage.statusTag).toHaveText('Received');
    });

    await test.step('Validation on receive already received inbound', async () => {
      // the server-side already-received guard can lag behind the visible
      // status, in which case the click opens the wizard instead of showing
      // the error; retry the whole navigation until the guard kicks in
      await expect(async () => {
        await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
        await stockMovementShowPage.isLoaded();
        await stockMovementShowPage.receiveButton.click();
        await expect(stockMovementShowPage.errorMessage).toBeVisible({
          timeout: 5000,
        });
      }).toPass({ timeout: 30000, intervals: [1000, 2000] });
      await expect(stockMovementShowPage.errorMessage).toContainText(
        'Stock movement ' +
          STOCK_MOVEMENT.identifier +
          ' has already been received'
      );
    });
  });
});
