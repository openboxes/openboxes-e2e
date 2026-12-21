import AppConfig from '@/config/AppConfig';
import { LOCATION_URL } from '@/constants/applicationUrls';
import { ShipmentType } from '@/constants/ShipmentType';
import { expect, test } from '@/fixtures/fixtures';
import { Product } from '@/generated/ProductCodes.generated';
import { StockMovementResponse } from '@/types';
import BinLocationUtils from '@/utils/BinLocationUtils';
import { deleteShipment } from '@/utils/shipmentUtils';
import UniqueIdentifier from '@/utils/UniqueIdentifier';

test.describe('Edit Bin Location when receive inbound stock movement', () => {
  test.describe.configure({ timeout: 60000 });
  //timeout has been added for this test to make sure that the content on bin location tab will load as it can include a lot of data
  let STOCK_MOVEMENT: StockMovementResponse;
  const uniqueIdentifier = new UniqueIdentifier();
  const binLocationName = uniqueIdentifier.generateUniqueString('bin');

  test.beforeEach(
    async ({
      supplierLocationService,
      mainLocationService,
      stockMovementService,
      productService,
      page,
      locationListPage,
      createLocationPage,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      const mainLocation = await mainLocationService.getLocation();
      const PRODUCT_ONE = await productService.getProduct(Product.ONE);
      const PRODUCT_TWO = await productService.getProduct(Product.TWO);

      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          { productId: PRODUCT_ONE.id, quantity: 20 },
          { productId: PRODUCT_TWO.id, quantity: 10 },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });

      await test.step('Create bin location for location', async () => {
        await page.goto(LOCATION_URL.list());
        await locationListPage.searchByLocationNameField.fill(
          mainLocation.name
        );
        await locationListPage.findButton.click();
        await expect(
          locationListPage.getLocationEditButton(mainLocation.name)
        ).toBeVisible();
        await locationListPage.getLocationEditButton(mainLocation.name).click();
        await createLocationPage.binLocationTab.click();
        await createLocationPage.binLocationTabSection.isLoaded();
        await createLocationPage.binLocationTabSection.addBinLocationButton.click();
        await createLocationPage.binLocationTabSection.addBinLocationDialog.binLocationNameField.fill(
          binLocationName
        );
        await createLocationPage.binLocationTabSection.addBinLocationDialog.saveButton.click();
      });
    }
  );

  test.afterEach(
    async ({
      stockMovementService,
      locationService,
      page,
      locationListPage,
      mainLocationService,
      createLocationPage,
    }) => {
      const mainLocation = await mainLocationService.getLocation();
      const receivingBin =
        AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
      await deleteShipment({
        stockMovementService,
        STOCK_MOVEMENT,
        cleanup: async () => {
          await test.step('Deactivate created bin location', async () => {
            await page.goto(LOCATION_URL.list());
            await locationListPage.searchByLocationNameField.fill(
              mainLocation.name
            );
            await locationListPage.findButton.click();
            await expect(
              locationListPage.getLocationEditButton(mainLocation.name)
            ).toBeVisible();
            await locationListPage
              .getLocationEditButton(mainLocation.name)
              .click();
            await createLocationPage.binLocationTab.click();
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.searchField.fill(
              binLocationName
            );
            await createLocationPage.binLocationTabSection.searchField.press(
              'Enter'
            );
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.editBinButton.click();
            await createLocationPage.locationConfigurationTab.click();
            await createLocationPage.locationConfigurationTabSection.activeCheckbox.uncheck();
            await createLocationPage.locationConfigurationTabSection.saveButton.click();
          });

          await BinLocationUtils.deleteReceivingBin({
            locationService,
            mainLocationService,
            receivingBin,
          });
        },
      });
    }
  );

  test('Edit Bin location when receive', async ({
    stockMovementShowPage,
    receivingPage,
    productShowPage,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Edit bin when receive item', async () => {
      await receivingPage.receivingStep.enableShowPutaway();
      await receivingPage.receivingStep.table
        .row(1)
        .selectBinLocation(binLocationName);
      await expect(
        receivingPage.receivingStep.table.row(1).selectedBinLocation
      ).toHaveText(binLocationName);
      await receivingPage.receivingStep.table
        .row(1)
        .receivingNowField.numberbox.fill('10');
    });

    await test.step('Go to check page', async () => {
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
    });

    await test.step('Assert bin on check page and finish receipt of item', async () => {
      await expect(
        receivingPage.checkStep.table.getCellValue(1, 'Location')
      ).toHaveText(binLocationName);
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Assert edited bin on Packing list', async () => {
      await expect(
        stockMovementShowPage.packingListTable.row(1).binLocation
      ).toHaveText(binLocationName);
    });

    await test.step('Go to product page and assert bin location', async () => {
      await stockMovementShowPage.packingListTable.row(1).product.click();
      await productShowPage.inStockTab.click();
      await productShowPage.inStockTabSection.isLoaded();
      // the product has stock in other bins too, so the row order isn't fixed
      const rowIndex =
        await productShowPage.inStockTabSection.getRowIndexByBinLocation(
          binLocationName
        );
      await expect(
        productShowPage.inStockTabSection.row(rowIndex).binLocation
      ).toHaveText(binLocationName);
    });
  });
});

test.describe('Edit Bin Location to bin with zone when receive inbound stock movement', () => {
  test.describe.configure({ timeout: 60000 });
  //timeout has been added for this test to make sure that the content on bin location tab will load as it can include a lot of data
  let STOCK_MOVEMENT: StockMovementResponse;
  const uniqueIdentifier = new UniqueIdentifier();
  const binLocationName = uniqueIdentifier.generateUniqueString('bin');
  const zoneLocationName = uniqueIdentifier.generateUniqueString('zone');

  test.beforeEach(
    async ({
      supplierLocationService,
      mainLocationService,
      stockMovementService,
      productService,
      page,
      locationListPage,
      createLocationPage,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      const mainLocation = await mainLocationService.getLocation();
      const PRODUCT_ONE = await productService.getProduct(Product.ONE);
      const PRODUCT_TWO = await productService.getProduct(Product.TWO);

      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          { productId: PRODUCT_ONE.id, quantity: 20 },
          { productId: PRODUCT_TWO.id, quantity: 10 },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });

      await test.step('Create zone for location', async () => {
        await page.goto(LOCATION_URL.list());
        await locationListPage.searchByLocationNameField.fill(
          mainLocation.name
        );
        await locationListPage.findButton.click();
        await expect(
          locationListPage.getLocationEditButton(mainLocation.name)
        ).toBeVisible();
        await locationListPage.getLocationEditButton(mainLocation.name).click();
        await createLocationPage.zoneLocationTab.click();
        await createLocationPage.zoneLocationTabSection.isLoaded();
        await createLocationPage.zoneLocationTabSection.addZoneLocationButton.click();
        await createLocationPage.zoneLocationTabSection.addZoneLocationDialog.zoneLocationNameField.fill(
          zoneLocationName
        );
        await createLocationPage.zoneLocationTabSection.addZoneLocationDialog.saveButton.click();
        await createLocationPage.zoneLocationTabSection.isLoaded();
      });

      await test.step('Create bin location for location and assign created zone', async () => {
        await createLocationPage.binLocationTab.click();
        await createLocationPage.binLocationTabSection.isLoaded();
        await createLocationPage.binLocationTabSection.addBinLocationButton.click();
        await createLocationPage.binLocationTabSection.addBinLocationDialog.binLocationNameField.fill(
          binLocationName
        );
        await createLocationPage.binLocationTabSection.addBinLocationDialog.saveButton.click();
        await createLocationPage.binLocationTab.click();
        await createLocationPage.binLocationTabSection.searchField.fill(
          binLocationName
        );
        await createLocationPage.binLocationTabSection.searchField.press(
          'Enter'
        );
        await createLocationPage.binLocationTabSection.isLoaded();
        await createLocationPage.binLocationTabSection.editBinButton.click();
        await createLocationPage.locationDetailsTabSection.zoneLocationSelect.click();
        await createLocationPage.locationDetailsTabSection
          .getZoneLocation(zoneLocationName)
          .click();
        await createLocationPage.locationDetailsTabSection.saveButton.click();
      });
    }
  );

  test.afterEach(
    async ({
      stockMovementService,
      locationService,
      page,
      locationListPage,
      mainLocationService,
      createLocationPage,
    }) => {
      const mainLocation = await mainLocationService.getLocation();
      const receivingBin =
        AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
      await deleteShipment({
        stockMovementService,
        STOCK_MOVEMENT,
        cleanup: async () => {
          await test.step('Deactivate created bin location', async () => {
            await page.goto(LOCATION_URL.list());
            await locationListPage.searchByLocationNameField.fill(
              mainLocation.name
            );
            await locationListPage.findButton.click();
            await expect(
              locationListPage.getLocationEditButton(mainLocation.name)
            ).toBeVisible();
            await locationListPage
              .getLocationEditButton(mainLocation.name)
              .click();
            await createLocationPage.binLocationTab.click();
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.searchField.fill(
              binLocationName
            );
            await createLocationPage.binLocationTabSection.searchField.press(
              'Enter'
            );
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.editBinButton.click();
            await createLocationPage.locationConfigurationTab.click();
            await createLocationPage.locationConfigurationTabSection.activeCheckbox.uncheck();
            await createLocationPage.locationConfigurationTabSection.saveButton.click();
          });

          await test.step('Deactivate created zone location', async () => {
            await createLocationPage.zoneLocationTab.click();
            await createLocationPage.zoneLocationTabSection.isLoaded();
            await createLocationPage.zoneLocationTabSection.searchField.fill(
              zoneLocationName
            );
            await createLocationPage.zoneLocationTabSection.searchField.press(
              'Enter'
            );
            await createLocationPage.zoneLocationTabSection.isLoaded();
            await createLocationPage.zoneLocationTabSection.editZoneButton.click();
            await createLocationPage.locationConfigurationTab.click();
            await createLocationPage.locationConfigurationTabSection.activeCheckbox.uncheck();
            await createLocationPage.locationConfigurationTabSection.saveButton.click();
          });

          await BinLocationUtils.deleteReceivingBin({
            locationService,
            mainLocationService,
            receivingBin,
          });
        },
      });
    }
  );

  test('Edit Bin location when receive to bin wih zone', async ({
    stockMovementShowPage,
    receivingPage,
    productShowPage,
  }) => {
    await test.step('Go to stock movement show page', async () => {
      await stockMovementShowPage.goToPage(STOCK_MOVEMENT.id);
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Go to shipment receiving page', async () => {
      await stockMovementShowPage.receiveButton.click();
      await receivingPage.receivingStep.isLoaded();
    });

    await test.step('Edit bin when receive item', async () => {
      await receivingPage.receivingStep.enableShowPutaway();
      await receivingPage.receivingStep.table
        .row(1)
        .selectBinLocation(binLocationName);
      await expect(
        receivingPage.receivingStep.table.row(1).selectedBinLocation
      ).toHaveText(binLocationName);
      await receivingPage.receivingStep.table
        .row(1)
        .receivingNowField.numberbox.fill('10');
    });

    await test.step('Go to check page', async () => {
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
    });

    await test.step('Assert bin on check page and finish receipt of item', async () => {
      await expect(
        receivingPage.checkStep.table.getCellValue(1, 'Location')
      ).toHaveText(binLocationName);
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Assert edited bin on Packing list', async () => {
      await stockMovementShowPage.packingListTable.isLoaded();
      await expect(
        stockMovementShowPage.packingListTable.row(1).binLocation
      ).toHaveText(binLocationName);
    });

    await test.step('Go to product page and assert bin location', async () => {
      await stockMovementShowPage.packingListTable.row(1).product.click();
      await productShowPage.inStockTab.click();
      await productShowPage.inStockTabSection.isLoaded();
      // the product has stock in other bins too, so the row order isn't fixed
      const rowIndex =
        await productShowPage.inStockTabSection.getRowIndexByBinLocation(
          binLocationName
        );
      await expect(
        productShowPage.inStockTabSection.row(rowIndex).zoneLocation
      ).toHaveText(zoneLocationName);
      await expect(
        productShowPage.inStockTabSection.row(rowIndex).binLocation
      ).toHaveText(binLocationName);
    });
  });
});

test.describe('Edit Bin Location when receive for all lines', () => {
  test.describe.configure({ timeout: 60000 });
  //timeout has been added for this test to make sure that the content on bin location tab will load as it can include a lot of data
  let STOCK_MOVEMENT: StockMovementResponse;
  const uniqueIdentifier = new UniqueIdentifier();
  const binLocationName = uniqueIdentifier.generateUniqueString('bin');

  test.beforeEach(
    async ({
      supplierLocationService,
      mainLocationService,
      stockMovementService,
      productService,
      page,
      locationListPage,
      createLocationPage,
    }) => {
      const supplierLocation = await supplierLocationService.getLocation();
      const mainLocation = await mainLocationService.getLocation();
      const PRODUCT_ONE = await productService.getProduct(Product.ONE);
      const PRODUCT_TWO = await productService.getProduct(Product.TWO);

      STOCK_MOVEMENT = await stockMovementService.createInbound({
        originId: supplierLocation.id,
      });

      await stockMovementService.addItemsToInboundStockMovement(
        STOCK_MOVEMENT.id,
        [
          { productId: PRODUCT_ONE.id, quantity: 20 },
          { productId: PRODUCT_TWO.id, quantity: 10 },
        ]
      );

      await stockMovementService.sendInboundStockMovement(STOCK_MOVEMENT.id, {
        shipmentType: ShipmentType.AIR,
      });

      await test.step('Create bin location for location', async () => {
        await page.goto(LOCATION_URL.list());
        await locationListPage.searchByLocationNameField.fill(
          mainLocation.name
        );
        await locationListPage.findButton.click();
        await expect(
          locationListPage.getLocationEditButton(mainLocation.name)
        ).toBeVisible();
        await locationListPage.getLocationEditButton(mainLocation.name).click();
        await createLocationPage.binLocationTab.click();
        await createLocationPage.binLocationTabSection.isLoaded();
        await createLocationPage.binLocationTabSection.addBinLocationButton.click();
        await createLocationPage.binLocationTabSection.addBinLocationDialog.binLocationNameField.fill(
          binLocationName
        );
        await createLocationPage.binLocationTabSection.addBinLocationDialog.saveButton.click();
      });
    }
  );

  test.afterEach(
    async ({
      stockMovementService,
      locationService,
      page,
      locationListPage,
      mainLocationService,
      createLocationPage,
    }) => {
      const mainLocation = await mainLocationService.getLocation();
      const receivingBin =
        AppConfig.instance.receivingBinPrefix + STOCK_MOVEMENT.identifier;
      await deleteShipment({
        stockMovementService,
        STOCK_MOVEMENT,
        cleanup: async () => {
          await test.step('Deactivate created bin location', async () => {
            await page.goto(LOCATION_URL.list());
            await locationListPage.searchByLocationNameField.fill(
              mainLocation.name
            );
            await locationListPage.findButton.click();
            await expect(
              locationListPage.getLocationEditButton(mainLocation.name)
            ).toBeVisible();
            await locationListPage
              .getLocationEditButton(mainLocation.name)
              .click();
            await createLocationPage.binLocationTab.click();
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.searchField.fill(
              binLocationName
            );
            await createLocationPage.binLocationTabSection.searchField.press(
              'Enter'
            );
            await createLocationPage.binLocationTabSection.isLoaded();
            await createLocationPage.binLocationTabSection.editBinButton.click();
            await createLocationPage.locationConfigurationTab.click();
            await createLocationPage.locationConfigurationTabSection.activeCheckbox.uncheck();
            await createLocationPage.locationConfigurationTabSection.saveButton.click();
          });

          await BinLocationUtils.deleteReceivingBin({
            locationService,
            mainLocationService,
            receivingBin,
          });
        },
      });
    }
  );

  test('Edit Bin location when receive for all lines', async ({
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

    await test.step('Edit bin for the first line and fill it down to all lines', async () => {
      await receivingPage.receivingStep.enableShowPutaway();
      await receivingPage.receivingStep.table
        .row(1)
        .selectBinLocation(binLocationName);
      await receivingPage.receivingStep.table.autofillLocation(
        'Fill down from top row'
      );
      await expect(
        receivingPage.receivingStep.table.autofillLocationConfirmDialog
      ).toBeVisible();
      await receivingPage.receivingStep.table.acceptAutofillLocationConfirmDialog.click();
      await expect(
        receivingPage.receivingStep.table.row(1).selectedBinLocation
      ).toHaveText(binLocationName);
      await expect(
        receivingPage.receivingStep.table.row(2).selectedBinLocation
      ).toHaveText(binLocationName);
    });

    await test.step('Autofill qty and go to check page', async () => {
      await receivingPage.receivingStep.autofillQuantitiesButton.click();
      await receivingPage.nextButton.click();
      await receivingPage.checkStep.isLoaded();
    });

    await test.step('Finish receipt of item', async () => {
      await expect(
        receivingPage.checkStep.table.getCellValue(1, 'Location')
      ).toHaveText(binLocationName);
      await expect(
        receivingPage.checkStep.table.getCellValue(2, 'Location')
      ).toHaveText(binLocationName);
      await receivingPage.checkStep.receiveShipmentButton.click();
      await stockMovementShowPage.isLoaded();
    });

    await test.step('Assert edited bin on Packing list', async () => {
      await stockMovementShowPage.packingListTable.isLoaded();
      await expect(
        stockMovementShowPage.packingListTable.row(1).binLocation
      ).toHaveText(binLocationName);
      await expect(
        stockMovementShowPage.packingListTable.row(2).binLocation
      ).toHaveText(binLocationName);
    });
  });
});
