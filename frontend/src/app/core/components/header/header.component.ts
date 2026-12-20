import { Component, Input, Output, EventEmitter, inject } from '@angular/core';
import {
  IonToolbar,
  IonTitle,
  IonButtons,
  IonButton,
  IonIcon,
  IonBackButton,
  NavController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import { arrowBackOutline, logOutOutline, personOutline } from 'ionicons/icons';

@Component({
  selector: 'app-header',
  templateUrl: './header.component.html',
  styleUrls: ['./header.component.scss'],
  standalone: true,
  imports: [IonToolbar, IonTitle, IonButtons, IonButton, IonIcon, IonBackButton],
})
export class HeaderComponent {
  @Input() title = '';
  @Input() defaultHref: string | null = null;
  @Input() showCustomBack = false;
  @Input() showLogout = false;
  @Input() showAdminAvatar = false;

  @Output() customBack = new EventEmitter<void>();
  @Output() logout = new EventEmitter<void>();

  private readonly navCtrl = inject(NavController);

  constructor() {
    addIcons({
      arrowBackOutline,
      logOutOutline,
      personOutline,
    });
  }

  onBackClick() {
    if (this.showCustomBack) {
      this.customBack.emit();
    } else if (this.defaultHref) {
      this.navCtrl.navigateBack(this.defaultHref);
    }
  }

  onLogout() {
    this.logout.emit();
  }

  onAvatarClick() {
    this.navCtrl.navigateForward('/admin/perfil');
  }
}
