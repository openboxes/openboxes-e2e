import { expect, Page } from '@playwright/test';

import BasePageModel from '@/pages/BasePageModel';
import EditModalTable from '@/pages/receiving/components/EditModalTable';

class EditModal extends BasePageModel {
  table: EditModalTable;

  constructor(page: Page) {
    super(page);
    this.table = new EditModalTable(page);
  }

  get modal() {
    return this.page.getByTestId('receiving-edit-line-item-modal');
  }

  async isLoaded() {
    await expect(this.modal).toBeVisible();
  }

  get saveButton() {
    return this.modal.getByRole('button', { name: 'Save', exact: true });
  }

  // On a slow backend the modal can take longer than the default assertion
  // timeout to close after Save, so this gets its own generous timeout
  // instead of retrying the click (Save is not safe to click twice).
  async saveAndClose() {
    await this.saveButton.click();
    await expect(this.modal).toBeHidden({ timeout: 30 * 1000 });
  }

  get cancelButton() {
    return this.modal.getByRole('button', { name: 'Cancel' });
  }

  get addLineButton() {
    return this.modal.getByTestId('add-new-record');
  }
}

export default EditModal;
