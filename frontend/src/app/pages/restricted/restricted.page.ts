import { Component } from '@angular/core';
import { RouterModule } from '@angular/router';
import {
  IonContent,
  IonButton,
  IonIcon,
  IonHeader
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  lockClosed,
  storefrontOutline,
  personOutline,
  helpCircleOutline
} from 'ionicons/icons';
import { HeaderComponent } from '../../core/components/header/header.component';

@Component({
  selector: 'app-restricted',
  templateUrl: './restricted.page.html',
  styleUrls: ['./restricted.page.scss'],
  standalone: true,
  imports: [
    RouterModule,
    HeaderComponent,
    IonContent,
    IonButton,
    IonIcon,
    IonHeader
  ]
})
export class RestrictedPage {
  constructor() {
    addIcons({
      lockClosed,
      storefrontOutline,
      personOutline,
      helpCircleOutline
    });
  }
}
