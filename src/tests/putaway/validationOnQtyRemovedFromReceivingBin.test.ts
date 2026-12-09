import PutawayService from '@/api/PutawayService';
import AppConfig from '@/config/AppConfig';
import { DASHBOARD_URL } from '@/constants/applicationUrls';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import ProductShowPage from '@/pages/product/productShow/ProductShowPage';
import { ProductResponse, StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { cleanupPendingPutaways } from '@/utils/putawayUtils';
import RefreshCachesUtils from '@/utils/RefreshCaches';
import {
  deleteShipment,
  getShipmentId,
  getShipmentItemId,
} from '@/utils/shipmentUtils';
import { byNameAsc } from '@/utils/sortUtils';

/**
  "Refresh Caches" only triggers RefreshProductAvailabilityJob (a Quartz job
  recomputing the whole location from the transaction ledger) and returns
  immediately - it does not wait for that job to finish, and the job's
  duration is highly variable (milliseconds to minutes depending on server
  load). Polling the putaway's own quantityAvailable is the only reliable way
  to know the job has actually caught up with an external stock change.
*/
async function waitForQuantityAvailable({
  putawayService,
  orderId,
  productId,
  expectedQuantity,
}: {
  putawayService: PutawayService;
  orderId: string;
  productId: string;
  expectedQuantity: number;
}) {
  await expect
    .poll(
      async () => {
        const putaway = await putawayService.getPutaway(orderId);
        const item = putaway?.data.putawayItems?.find(
          (it) => it['product.id'] === productId
        );
        return item?.quantityAvailable;
      },
      {
        message: `Waiting for the recorded stock change for product ${productId} to be reflected in putaway ${orderId}`,
        timeout: 120_000,
      }
    )
    .toBe(expectedQuantity);
}

test.describe('Assert validation on qty removed from receiving bin', () => {
  test.describe.configure({ timeout: 300_000 });
  let STOCK_MOVEMENT: StockMovementResponse;
  let PUTAWAY_ORDER_IDS: string[] = [];
  let product: ProductResponse;
  let product2: ProductResponse;

  test.beforeEach(
    async ({
      supplierLocationService,
      stockMovementService,
      productService,
      receivingService,
    }) => {
      PUTAWAY_ORDER_IDS = [];
      const supplierLocation = await supplierLocationService.getLocation();
      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      [product, product2] = [
        await productService.getProduct(Product.FIVE),
        await productService.getProduct(Product.FOUR),
      ].sort(byNameAsc);

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          { productId: product.id, quantity: 10 },
          { productId: product2.id, quantity: 10 },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });

      const { data: stockMovement } =
        await stockMovementService.getStockMovement(STOCK_MOVEMENT.id);
      const shipmentId = getShipmentId(stockMovement);
      const { data: receipt } = await receivingService.getReceipt(shipmentId);
      const receivingBin =
        AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;

      await receivingService.createReceivingBin(shipmentId, receipt);

      await receivingService.updateReceivingItems(shipmentId, [
        {
          shipmentItemId: getShipmentItemId(receipt, 0, 0),
          quantityReceiving: 10,
          binLocationName: receivingBin,
        },
        {
          shipmentItemId: getShipmentItemId(receipt, 0, 1),
          quantityReceiving: 10,
          binLocationName: receivingBin,
        },
      ]);
      await receivingService.completeReceipt(shipmentId);
    }
  );

  test.afterEach(
    async (
      {
        stockMovementService,
        transactionService,
        locationService,
        mainLocationService,
        putawayService,
      },
      testInfo
    ) => {
      const { allPutawaysCompleted } = await cleanupPendingPutaways({
        putawayService,
        putawayOrderIds: PUTAWAY_ORDER_IDS,
        testInfo,
      });

      if (allPutawaysCompleted) {
        await transactionService.deleteRecentTransactions(6);
      }

      const receivingBin =
        AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;

      // If the test failed before a putaway order was ever created,
      // deleteShipment's own candidate-poll can time out waiting for stock
      // that will never move on its own - nothing clears a receiving bin
      // that was never put away, so polling longer wouldn't help. Still
      // attempt the bin cleanup below so a merely transient miss recovers,
      // but swallow a second failure from it (deactivateReceivingBin itself
      // rejects while the bin still holds stock) and surface the original
      // error so a genuine leftover is reported, not silently dropped.
      try {
        await deleteShipment({ stockMovementService, STOCK_MOVEMENT });
      } catch (error) {
        await BinLocationUtils.deactivateReceivingBin({
          locationService,
          mainLocationService,
          receivingBin,
        }).catch(() => undefined);
        throw error;
      }

      await BinLocationUtils.deactivateReceivingBin({
        locationService,
        mainLocationService,
        receivingBin,
      });
    }
  );

  test('Assert validation on qty removed from receiving bin', async ({
    page,
    transactionListPage,
    editTransactionPage,
    stockMovementShowPage,
    createPutawayPage,
    internalLocationService,
    productShowPage,
    putawayDetailsPage,
    putawayListPage,
    putawayService,
    browser,
    navbar,
  }) => {
    const receivingBin =
      AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
    const internalLocation = await internalLocationService.getLocation();

    await test.step('Edit transaction date of transfer in', async () => {
      await page.goto(DASHBOARD_URL.base);
      await navbar.configurationButton.click();
      await navbar.transactions.click();
      // eslint-disable-next-line playwright/no-networkidle
      await page.waitForLoadState('networkidle');
      await transactionListPage.table.row(1).actionsButton.click();
      await transactionListPage.table.editButton.click();
      await editTransactionPage.transactionDetailsHeaderTab
        .row(2)
        .transactionDateMinuteSelect.click();
      await editTransactionPage.transactionDetailsHeaderTab
        .row(2)
        .decreaseMinute();
      await editTransactionPage.saveButton.click();
    });

    await test.step('Go to create putaway page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
      await RefreshCachesUtils.refreshCaches({
        navbar,
      });
      await navbar.inbound.click();
      await navbar.createPutaway.click();
      await createPutawayPage.isLoaded();
    });

    await test.step('Start putaway', async () => {
      await createPutawayPage.table
        .row(0)
        .getExpandBinLocation(receivingBin)
        .click();
      await expect(
        createPutawayPage.table.row(1).getProductName(product.name)
      ).toBeVisible();
      await expect(
        createPutawayPage.table.row(2).getProductName(product2.name)
      ).toBeVisible();
      await createPutawayPage.table.row(1).checkbox.click();
      await createPutawayPage.table.row(2).checkbox.click();
      PUTAWAY_ORDER_IDS.push(await createPutawayPage.startPutaway());
      await createPutawayPage.startStep.isLoaded();
    });

    await test.step('Select bin to putaway and go to next page', async () => {
      await createPutawayPage.startStep.table.row(1).putawayBinSelect.click();
      await createPutawayPage.startStep.table
        .row(1)
        .getPutawayBin(internalLocation.name)
        .click();
      await createPutawayPage.startStep.table.row(2).putawayBinSelect.click();
      await createPutawayPage.startStep.table
        .row(2)
        .getPutawayBin(internalLocation.name)
        .click();
      await createPutawayPage.startStep.nextButton.click();
      await createPutawayPage.completeStep.isLoaded();
    });

    await test.step('Open new tab and edit qty to 0 in receiving bin on stock card', async () => {
      const newPage = await browser.newPage();
      const newProductShowPage = new ProductShowPage(newPage);
      await newProductShowPage.goToPage(product.id);
      await newProductShowPage.recordStockButton.click();
      await newProductShowPage.recordStock.lineItemsTable
        .getRowByBinLocation(receivingBin)
        .newQuantity.getByRole('textbox')
        .fill('0');
      await newProductShowPage.recordStock.lineItemsTable.saveButton.click();
      await newPage.close();
    });

    await test.step('Wait for the recorded qty change to settle', async () => {
      await waitForQuantityAvailable({
        putawayService,
        orderId: PUTAWAY_ORDER_IDS[0],
        productId: product.id,
        expectedQuantity: 0,
      });
    });

    await test.step('Try to complete putaway and assert error message', async () => {
      await createPutawayPage.completeStep.isLoaded();
      await createPutawayPage.completeStep.completePutawayButton.click();
      await expect(
        createPutawayPage.completeStep.validationOnQtyInReceivingBin
      ).toBeVisible();
    });

    await test.step('Go backward and assert validation', async () => {
      await createPutawayPage.completeStep.editButton.click();
      await createPutawayPage.startStep.isLoaded();
      await expect(createPutawayPage.startStep.saveButton).toBeDisabled();
      await expect(createPutawayPage.startStep.nextButton).toBeDisabled();
      await createPutawayPage.startStep.table.row(1).editButton.click();
      await createPutawayPage.startStep.table.row(1).quantityInput.hover();
      await createPutawayPage.startStep.table.assertValidationOnQtyField(
        'Quantity cannot be greater than original putaway item quantity'
      );
    });

    await test.step('Delete invalid line', async () => {
      await expect(createPutawayPage.startStep.table.rows).toHaveCount(3);
      await createPutawayPage.startStep.table.row(1).deleteButton.click();
      await expect(createPutawayPage.startStep.table.rows).toHaveCount(2);
      await expect(createPutawayPage.startStep.saveButton).toBeEnabled();
      await expect(createPutawayPage.startStep.nextButton).toBeEnabled();
    });

    const putawayOrderIdentifier =
      await createPutawayPage.startStep.orderNumberValue.textContent();

    const putawayOrderIdentifierContent = `${putawayOrderIdentifier}`
      .toString()
      .trim();

    await test.step('Save putaway', async () => {
      await createPutawayPage.startStep.saveButton.click();
    });

    await test.step('Edit qty to lower in receiving bin when putaway started', async () => {
      await productShowPage.goToPage(product2.id);
      await productShowPage.recordStockButton.click();
      await productShowPage.recordStock.lineItemsTable
        .getRowByBinLocation(receivingBin)
        .newQuantity.getByRole('textbox')
        .fill('5');
      await productShowPage.recordStock.lineItemsTable.saveButton.click();
    });

    await test.step('Wait for the recorded qty change to settle', async () => {
      await waitForQuantityAvailable({
        putawayService,
        orderId: PUTAWAY_ORDER_IDS[0],
        productId: product2.id,
        expectedQuantity: 5,
      });
    });

    await test.step('Go to putaway list page and edit created pending putaway', async () => {
      await putawayListPage.goToPage();
      await putawayListPage.isLoaded();
      const row = putawayListPage.table.rowByOrderNumber(
        putawayOrderIdentifierContent
      );
      await row.actionsButton.click();
      await row.viewOrderDetails.click();
      await putawayDetailsPage.isLoaded();
    });

    await test.step('Edit pending putaway and assert validation on qty', async () => {
      await putawayDetailsPage.editButton.click();
      await createPutawayPage.startStep.isLoaded();
      await expect(createPutawayPage.startStep.saveButton).toBeDisabled();
      await expect(createPutawayPage.startStep.nextButton).toBeDisabled();
      await createPutawayPage.startStep.table.row(1).editButton.click();
      await createPutawayPage.startStep.table.row(1).quantityInput.hover();
      await createPutawayPage.startStep.table.assertValidationOnQtyField(
        'Quantity cannot be greater than original putaway item quantity'
      );
    });

    await test.step('Edit qty in pending putaway', async () => {
      await createPutawayPage.startStep.table.row(1).quantityInput.fill('5');
      await expect(createPutawayPage.startStep.saveButton).toBeEnabled();
      await expect(createPutawayPage.startStep.nextButton).toBeEnabled();
    });

    await test.step('Complete putaway', async () => {
      await createPutawayPage.startStep.nextButton.click();
      await createPutawayPage.completeStep.isLoaded();
      await createPutawayPage.completeStep.completePutawayButton.click();
      await putawayDetailsPage.isLoaded();
      await expect(putawayDetailsPage.statusTag).toHaveText('Completed');
    });

    await test.step('Assert putaway bin and qty on stock card', async () => {
      await productShowPage.goToPage(product2.id);
      await productShowPage.inStockTab.click();
      await productShowPage.inStockTabSection.isLoaded();
      await expect(
        productShowPage.inStockTabSection.row(2).binLocation
      ).toHaveText(internalLocation.name);
      await expect(
        productShowPage.inStockTabSection.row(2).quantityOnHand
      ).toHaveText('5');
    });
  });
});
