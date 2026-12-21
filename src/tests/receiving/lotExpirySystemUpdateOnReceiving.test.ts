import AppConfig from '@/config/AppConfig';
import { DateFormat } from '@/constants/DateFormats';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { formatDate, getDateByOffset, getToday } from '@/utils/DateUtils';
import { deleteShipment } from '@/utils/shipmentUtils';
import UniqueIdentifier from '@/utils/UniqueIdentifier';

test.describe('Lot number system expiry date modification on receiving workflow', () => {
  // These tests create and receive a stock movement, then edit it in the
  // receiving edit modal - on a slow backend the Save button stays disabled
  // longer than the default 60s test timeout allows.
  test.describe.configure({ timeout: 90 * 1000 });

  const STOCK_MOVEMENTS: StockMovementResponse[] = [];

  test.afterEach(
    async ({
      stockMovementShowPage,
      stockMovementService,
      locationService,
      mainLocationService,
    }) => {
      // TODO: Improve this one, it is prone to getting stuck if there are not deleted SMs in the tested location
      while (STOCK_MOVEMENTS.length > 0) {
        const STOCK_MOVEMENT = STOCK_MOVEMENTS.pop() as StockMovementResponse;

        await test.step(`Go to stock movement "${STOCK_MOVEMENT.id}" show page`, async () => {
          await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
          await stockMovementShowPage.waitForUrl();
          await stockMovementShowPage.isLoaded();
        });

        await test.step(`Delete stock movement "${STOCK_MOVEMENT.id}"`, async () => {
          await deleteShipment({
            stockMovementService,
            STOCK_MOVEMENT,
            cleanup: async () => {
              const receivingBin =
                AppConfig.instance.receivingBinPrefix +
                STOCK_MOVEMENT.identifier;
              await BinLocationUtils.deleteReceivingBin({
                locationService,
                mainLocationService,
                receivingBin,
              });
            },
          });
        });
      }
    }
  );

  test('Edit lot expiration date on a new lot does not render a confirmation modal', async ({
    page,
    stockMovementShowPage,
    receivingPage,
    stockMovementService,
    productService,
    productShowPage,
    supplierLocationService,
  }) => {
    const uniqueIdentifier = new UniqueIdentifier();

    let STOCK_MOVEMENT: StockMovementResponse;

    const TEST_INPUT_STOCK_NEW_LOT = {
      lotNumber: uniqueIdentifier.generateUniqueString('lot'),
      expirationDate: getDateByOffset(getToday(), 1),
    };

    const UPDATED_EXPIRY_DATE_NEW_LOT = getDateByOffset(getToday(), 2);

    const product = await productService.getProduct(Product.ONE);

    await test.step('Ensure that lot number does not exist in product stock', async () => {
      await productShowPage.goToPage(product.id);
      await productShowPage.recordStockButton.click();
      await expect(
        productShowPage.recordStock.lineItemsTable.table
      ).not.toContainText(TEST_INPUT_STOCK_NEW_LOT.lotNumber);
    });

    await test.step('Create inbound stock movement', async () => {
      const supplierLocation = await supplierLocationService.getLocation();
      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });
      STOCK_MOVEMENTS.push(STOCK_MOVEMENT);
    });

    await test.step('Add item to stock movement', async () => {
      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          {
            productId: product.id,
            quantity: 10,
            lotNumber: TEST_INPUT_STOCK_NEW_LOT.lotNumber,
            expirationDate: TEST_INPUT_STOCK_NEW_LOT.expirationDate,
          },
        ]
      );
    });

    await test.step('Send stock movement', async () => {
      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });
    });

    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.waitForUrl();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Start receiving process', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Open edit modal of receving item', async () => {
      await receivingPage.receivingStep.table.row(1).editButton.click();
      await expect(receivingPage.receivingStep.editModal.modal).toBeVisible();
    });

    await test.step('Update expiration date of selected item lot', async () => {
      // receiving now is required in the edit modal
      await receivingPage.receivingStep.editModal.table
        .row(1)
        .receivingNowField.numberbox.fill('10');
      // the quantity cell only commits its typed value to form state on
      // blur, so it must be blurred before the date field is touched, or
      // the uncommitted value is lost
      await page.keyboard.press('Tab');
      await receivingPage.receivingStep.editModal.table
        .row(1)
        .expiryDatePickerField.fillWithFormat(
          UPDATED_EXPIRY_DATE_NEW_LOT,
          DateFormat.DISPLAY
        );

      await receivingPage.receivingStep.editModal.saveButton.click();
    });

    await test.step('Edit modal should be hidden after save', async () => {
      await expect(receivingPage.receivingStep.editModal.modal).toBeHidden();
    });

    await test.step('Warning popup should not be visible after save', async () => {
      await expect(
        receivingPage.receivingStep.updateExpiryDatePopup.tableDialog
      ).toBeHidden();
    });

    await test.step('Autofill all quantities of receving items', async () => {
      await receivingPage.receivingStep.autofillQuantitiesButton.click();
    });

    await test.step('Go to next step', async () => {
      await receivingPage.nextButton.click();
    });

    await test.step('Receive shipment', async () => {
      await receivingPage.checkStep.isLoaded();
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Ensure that lot number exist in product stock', async () => {
      await productShowPage.goToPage(product.id);
      await productShowPage.recordStockButton.click();
      await expect(
        productShowPage.recordStock.lineItemsTable.table
      ).toContainText(TEST_INPUT_STOCK_NEW_LOT.lotNumber);
    });

    await test.step('Ensure that lot has updated expiration date', async () => {
      await expect(
        productShowPage.recordStock.lineItemsTable
          .getRowByLot(TEST_INPUT_STOCK_NEW_LOT.lotNumber)
          .first()
      ).toContainText(
        formatDate(UPDATED_EXPIRY_DATE_NEW_LOT, DateFormat.DISPLAY)
      );
    });
  });

  test.describe('Update existing lot', () => {
    // These tests create and receive a second stock movement on top of the
    // shared beforeEach setup, leaving little margin under the default 60s
    // timeout, so a brief backend slowdown is enough to time them out.
    test.describe.configure({ timeout: 90 * 1000 });

    const TEST_INPUT_STOCK_EXISTING_LOT = {
      lotNumber: 'lot',
      expirationDate: getDateByOffset(getToday(), 3),
    };

    const UPDATED_EXPIRY_DATE = getDateByOffset(getToday(), 4);

    test.beforeEach(
      async ({
        stockMovementShowPage,
        receivingPage,
        stockMovementService,
        productService,
        productShowPage,
        supplierLocationService,
      }) => {
        const uniqueIdentifier = new UniqueIdentifier();

        let STOCK_MOVEMENT: StockMovementResponse;

        const product = await productService.getProduct(Product.ONE);

        TEST_INPUT_STOCK_EXISTING_LOT.lotNumber =
          uniqueIdentifier.generateUniqueString('lot');

        await test.step('Ensure that lot number does not exist in product stock', async () => {
          await productShowPage.goToPage(product.id);
          await productShowPage.recordStockButton.click();
          await expect(
            productShowPage.recordStock.lineItemsTable.table
          ).not.toContainText(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber);
        });

        await test.step('Create inbound stock movement', async () => {
          const supplierLocation = await supplierLocationService.getLocation();
          STOCK_MOVEMENT = await stockMovementService.createInbound({
            originId: supplierLocation.id,
          });
          STOCK_MOVEMENTS.push(STOCK_MOVEMENT);
        });

        await test.step('Add item to stock movement', async () => {
          await stockMovementService.addItemsToInboundStockMovement(
            STOCK_MOVEMENT.id,
            [
              {
                productId: product.id,
                quantity: 10,
                lotNumber: TEST_INPUT_STOCK_EXISTING_LOT.lotNumber,
                expirationDate: TEST_INPUT_STOCK_EXISTING_LOT.expirationDate,
              },
            ]
          );
        });

        await test.step('Send stock movement', async () => {
          await stockMovementService.sendInboundStockMovement(
            STOCK_MOVEMENT.id,
            {
              shipmentType: ShipmentType.AIR,
            }
          );
        });

        await test.step('Go to stock movement show page', async () => {
          await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
          await stockMovementShowPage.waitForUrl();
          await stockMovementShowPage.isLoaded();
        });

        await test.step('Start receiving process', async () => {
          await stockMovementShowPage.receiveButton.click();
          await receivingPage.receivingStep.isLoaded();
        });

        await test.step('Autofill all quantities of receving items', async () => {
          await receivingPage.receivingStep.autofillQuantitiesButton.click();
        });

        await test.step('Go to next step', async () => {
          await receivingPage.nextButton.click();
        });

        await test.step('Receive shipment', async () => {
          await receivingPage.checkStep.isLoaded();
          await receivingPage.checkStep.receiveShipmentButton.click();
          await stockMovementShowPage.isLoaded();
        });

        await test.step('Ensure that lot number exist in product stock', async () => {
          await productShowPage.goToPage(product.id);
          await productShowPage.recordStockButton.click();
          await expect(
            productShowPage.recordStock.lineItemsTable.table
          ).toContainText(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber);
        });
      }
    );

    test('Should not update expiration date on an existing lot when canceling popup', async ({
      page,
      stockMovementShowPage,
      receivingPage,
      stockMovementService,
      productService,
      productShowPage,
      supplierLocationService,
    }) => {
      let STOCK_MOVEMENT_2: StockMovementResponse;

      const product = await productService.getProduct(Product.ONE);

      await test.step('Create second inbound stock movement', async () => {
        const supplierLocation = await supplierLocationService.getLocation();
        STOCK_MOVEMENT_2 = await stockMovementService.createInbound({
          originId: supplierLocation.id,
        });
        STOCK_MOVEMENTS.push(STOCK_MOVEMENT_2);
      });

      await test.step('Add item to second stock movement', async () => {
        await stockMovementService.addItemsToInboundStockMovement(
          STOCK_MOVEMENT_2.id,
          [
            {
              productId: product.id,
              quantity: 10,
              lotNumber: TEST_INPUT_STOCK_EXISTING_LOT.lotNumber,
              expirationDate: TEST_INPUT_STOCK_EXISTING_LOT.expirationDate,
            },
          ]
        );
      });

      await test.step('Send second stock movement', async () => {
        await stockMovementService.sendInboundStockMovement(
          STOCK_MOVEMENT_2.id,
          {
            shipmentType: ShipmentType.AIR,
          }
        );
      });

      await test.step('Go to second stock movement show page', async () => {
        await stockMovementShowPage.goToPage(STOCK_MOVEMENT_2.id);
        await stockMovementShowPage.waitForUrl();
        await stockMovementShowPage.isLoaded();
      });

      await test.step('Start receiving process of second stock movement', async () => {
        await stockMovementShowPage.receiveButton.click();
        await receivingPage.receivingStep.isLoaded();
      });

      await test.step('Open edit modal of receving item', async () => {
        await receivingPage.receivingStep.table.row(1).editButton.click();
        await expect(receivingPage.receivingStep.editModal.modal).toBeVisible();
      });

      await test.step('Update expiration date of selected item lot', async () => {
        // receiving now is required in the edit modal
        await receivingPage.receivingStep.editModal.table
          .row(1)
          .receivingNowField.numberbox.fill('10');
        // the quantity cell only commits its typed value to form state on
        // blur, so it must be blurred before the date field is touched, or
        // the uncommitted value is lost
        await page.keyboard.press('Tab');
        await receivingPage.receivingStep.editModal.table
          .row(1)
          .expiryDatePickerField.fillWithFormat(
            UPDATED_EXPIRY_DATE,
            DateFormat.DISPLAY
          );

        await receivingPage.receivingStep.editModal.saveButton.click();
      });

      await test.step('Warning popup should be visible after save', async () => {
        await expect(
          receivingPage.receivingStep.updateExpiryDatePopup.tableDialog
        ).toBeVisible();
      });

      await test.step('Cancel update expiry date popup', async () => {
        await receivingPage.receivingStep.updateExpiryDatePopup.cancelButton.click();
        await expect(
          receivingPage.receivingStep.updateExpiryDatePopup.tableDialog
        ).toBeHidden();
      });

      await test.step('Close edit modal left open after canceling popup', async () => {
        await receivingPage.receivingStep.editModal.cancelButton.click();
        await expect(receivingPage.receivingStep.editModal.modal).toBeHidden();
      });

      await test.step('Autofill all quantities of receving items', async () => {
        await receivingPage.receivingStep.autofillQuantitiesButton.click();
      });

      await test.step('Go to next step', async () => {
        await receivingPage.nextButton.click();
      });

      await test.step('Receive shipment', async () => {
        await receivingPage.checkStep.isLoaded();
        await receivingPage.checkStep.receiveShipmentButton.click();
        await stockMovementShowPage.isLoaded();
      });

      await test.step('Ensure that lot number expiry date has not updated', async () => {
        await productShowPage.goToPage(product.id);
        await productShowPage.recordStockButton.click();
        await expect(
          productShowPage.recordStock.lineItemsTable.table
        ).toContainText(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber);

        await expect(
          productShowPage.recordStock.lineItemsTable
            .getRowByLot(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber)
            .first()
        ).toContainText(
          formatDate(
            TEST_INPUT_STOCK_EXISTING_LOT.expirationDate,
            DateFormat.DISPLAY
          )
        );
      });
    });

    test('Should update expiration date on an existing lot when confirming popup', async ({
      page,
      stockMovementShowPage,
      receivingPage,
      stockMovementService,
      productService,
      productShowPage,
      supplierLocationService,
    }) => {
      let STOCK_MOVEMENT_2: StockMovementResponse;

      const product = await productService.getProduct(Product.ONE);

      await test.step('Create second inbound stock movement', async () => {
        const supplierLocation = await supplierLocationService.getLocation();
        STOCK_MOVEMENT_2 = await stockMovementService.createInbound({
          originId: supplierLocation.id,
        });
        STOCK_MOVEMENTS.push(STOCK_MOVEMENT_2);
      });

      await test.step('Add item to second stock movement', async () => {
        await stockMovementService.addItemsToInboundStockMovement(
          STOCK_MOVEMENT_2.id,
          [
            {
              productId: product.id,
              quantity: 10,
              lotNumber: TEST_INPUT_STOCK_EXISTING_LOT.lotNumber,
              expirationDate: TEST_INPUT_STOCK_EXISTING_LOT.expirationDate,
            },
          ]
        );
      });

      await test.step('Send second stock movement', async () => {
        await stockMovementService.sendInboundStockMovement(
          STOCK_MOVEMENT_2.id,
          {
            shipmentType: ShipmentType.AIR,
          }
        );
      });

      await test.step('Go to second stock movement show page', async () => {
        await stockMovementShowPage.goToPage(STOCK_MOVEMENT_2.id);
        await stockMovementShowPage.waitForUrl();
        await stockMovementShowPage.isLoaded();
      });

      await test.step('Start receiving process of second stock movement', async () => {
        await stockMovementShowPage.receiveButton.click();
        await receivingPage.receivingStep.isLoaded();
      });

      await test.step('Open edit modal of receving item', async () => {
        await receivingPage.receivingStep.table.row(1).editButton.click();
        await expect(receivingPage.receivingStep.editModal.modal).toBeVisible();
      });

      await test.step('Update expiration date of selected item lot', async () => {
        // receiving now is required in the edit modal
        await receivingPage.receivingStep.editModal.table
          .row(1)
          .receivingNowField.numberbox.fill('10');
        // the quantity cell only commits its typed value to form state on
        // blur, so it must be blurred before the date field is touched, or
        // the uncommitted value is lost
        await page.keyboard.press('Tab');
        await receivingPage.receivingStep.editModal.table
          .row(1)
          .expiryDatePickerField.fillWithFormat(
            UPDATED_EXPIRY_DATE,
            DateFormat.DISPLAY
          );

        await receivingPage.receivingStep.editModal.saveButton.click();
      });

      await test.step('Warning popup should be visible after save', async () => {
        await expect(
          receivingPage.receivingStep.updateExpiryDatePopup.tableDialog
        ).toBeVisible();
      });

      await test.step('Confirm update expiry date popup', async () => {
        await receivingPage.receivingStep.updateExpiryDatePopup.confirmButton.click();
        await expect(
          receivingPage.receivingStep.updateExpiryDatePopup.tableDialog
        ).toBeHidden();
        await expect(receivingPage.receivingStep.editModal.modal).toBeHidden();
      });

      await test.step('Autofill all quantities of receving items', async () => {
        await receivingPage.receivingStep.autofillQuantitiesButton.click();
      });

      await test.step('Go to next step', async () => {
        await receivingPage.nextButton.click();
      });

      await test.step('Receive shipment', async () => {
        await receivingPage.checkStep.isLoaded();
        await receivingPage.checkStep.receiveShipmentButton.click();
        await stockMovementShowPage.isLoaded();
      });

      await test.step('Ensure that lot number expiry date has been updated', async () => {
        await productShowPage.goToPage(product.id);
        await productShowPage.recordStockButton.click();
        await expect(
          productShowPage.recordStock.lineItemsTable.table
        ).toContainText(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber);

        await expect(
          productShowPage.recordStock.lineItemsTable
            .getRowByLot(TEST_INPUT_STOCK_EXISTING_LOT.lotNumber)
            .first()
        ).toContainText(formatDate(UPDATED_EXPIRY_DATE, DateFormat.DISPLAY));
      });
    });
  });
});
