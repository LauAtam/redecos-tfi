import { Injectable, inject } from '@angular/core';
import { AlertController } from '@ionic/angular/standalone';

export interface ConfirmOptions {
  header: string;
  message: string;
  confirmText?: string;
  cancelText?: string;
  destructive?: boolean;
}

@Injectable({
  providedIn: 'root',
})
export class ConfirmService {
  private readonly alertController = inject(AlertController);

  async confirm(options: ConfirmOptions): Promise<boolean> {
    let confirmed = false;

    const alert = await this.alertController.create({
      header: options.header,
      message: options.message,
      buttons: [
        {
          text: options.cancelText ?? 'Cancelar',
          role: 'cancel',
        },
        {
          text: options.confirmText ?? 'Confirmar',
          role: options.destructive ? 'destructive' : 'confirm',
          cssClass: options.destructive ? 'alert-button-confirm-danger' : '',
          handler: () => {
            confirmed = true;
          },
        },
      ],
    });

    await alert.present();
    const { role } = await alert.onDidDismiss();
    return confirmed || (role !== 'cancel' && role !== 'backdrop' && role !== undefined);
  }
}
