import { expect } from '@playwright/test';

import InventoryService from '@/api/InventoryService';
import PutawayService from '@/api/PutawayService';
import ReceivingService from '@/api/ReceivingService';
import StockMovementService from '@/api/StockMovementService';
import AppConfig from '@/config/AppConfig';
import { ShipmentType } from '@/constants/ShipmentType';
import { ReceiptResponse, StockMovementResponse } from '@/types';

export const getShipmentId = (stockMovement: StockMovementResponse) => {
  return stockMovement.associations.shipment.id;
};

export const getReceivingBinName = (stockMovement: StockMovementResponse) => {
  return AppConfig.instance.receivingBinPrefix + stockMovement.identifier;
};

export const getShipmentItemId = (
  receipt: ReceiptResponse,
  containerIndex: number,
  shipmentItemIndex: number
) => {
  return receipt.containers[containerIndex].shipmentItems[shipmentItemIndex]
    .shipmentItemId;
};

/**
  Sends an inbound stock movement and receives the given quantities (one per
  line, in order) into a single receiving bin, then completes the receipt.
*/
export async function receiveInbound(
  {
    stockMovementService,
    receivingService,
  }: {
    stockMovementService: StockMovementService;
    receivingService: ReceivingService;
  },
  stockMovement: StockMovementResponse,
  quantities: number[],
  shipmentType: ShipmentType = ShipmentType.AIR
) {
  await stockMovementService.sendInboundStockMovement(stockMovement.id, {
    shipmentType,
  });

  const { data: refreshed } = await stockMovementService.getStockMovement(
    stockMovement.id
  );
  const shipmentId = getShipmentId(refreshed);
  const { data: receipt } = await receivingService.getReceipt(shipmentId);
  const receivingBin = getReceivingBinName(stockMovement);

  await receivingService.createReceivingBin(shipmentId, receipt);
  await receivingService.updateReceivingItems(
    shipmentId,
    quantities.map((quantity, index) => ({
      shipmentItemId: getShipmentItemId(receipt, 0, index),
      quantityReceiving: quantity,
      binLocationName: receivingBin,
    }))
  );
  await receivingService.completeReceipt(shipmentId);
}

/**
  Deletes a stock movement through the API regardless of the shipment status,
  rolling back the received and shipped events first when needed.

  A failed rollback (the shipment progressed further than a single-event
  rollback can cleanly undo, e.g. after a completed partial receipt) must not
  skip the caller's own cleanup (deactivating/deleting the receiving bin,
  restoring a changed location, etc.), or that leftover data never gets
  cleaned up. Pass it as `cleanup` so it always runs - even when deleteShipment
  itself throws - while the original error still fails the test.
*/
export async function deleteShipment({
  stockMovementService,
  STOCK_MOVEMENT,
  cleanup,
}: {
  STOCK_MOVEMENT: StockMovementResponse;
  stockMovementService: StockMovementService;
  cleanup?: () => Promise<void>;
}) {
  try {
    await deleteShipmentInner({ stockMovementService, STOCK_MOVEMENT });
  } catch (error) {
    await cleanup?.().catch(() => undefined);
    throw error;
  }
  await cleanup?.();
}

async function deleteShipmentInner({
  stockMovementService,
  STOCK_MOVEMENT,
}: {
  STOCK_MOVEMENT: StockMovementResponse;
  stockMovementService: StockMovementService;
}) {
  await stockMovementService.rollbackShipmentToStatus(
    STOCK_MOVEMENT.id,
    'PENDING'
  );
  await stockMovementService.deleteStockMovement(STOCK_MOVEMENT.id);

  // The server clears receiving-bin stock asynchronously after the stock
  // movement is deleted (a queued job that falls behind when many tests run
  // one after another), so a putaway candidate from this shipment can stay
  // visible for over a minute. Refresh the availability of the location right
  // away and then wait until the candidate is gone, so the next test (or the
  // clean-state validation) does not see a phantom row.
  const request = stockMovementService.getRequestContext();
  const putawayService = new PutawayService(request);
  const inventoryService = new InventoryService(request);
  const destinationId =
    STOCK_MOVEMENT.destination?.id ??
    AppConfig.instance.locations.main.readId();
  await inventoryService.refreshProductAvailability(destinationId);
  await expect
    .poll(
      async () => {
        const { data: candidates } =
          await putawayService.getPutawayCandidates(destinationId);
        // candidate references contain the receiving bin name
        // (e.g. "R-<identifier>") rather than the bare stock movement
        // identifier, and decay to null mid-deletion, so match loosely
        return candidates.filter((candidate) => {
          const references = [
            candidate['stockMovement.id'],
            candidate['stockMovement.name'],
            candidate['currentLocation.name'],
          ];
          return (
            references.every((reference) => !reference) ||
            references.some((reference) =>
              reference?.includes(STOCK_MOVEMENT.identifier)
            )
          );
        }).length;
      },
      {
        message: `Putaway candidates from ${STOCK_MOVEMENT.identifier} are still present after deleting the stock movement`,
        timeout: 30_000,
      }
    )
    .toBe(0);
}
