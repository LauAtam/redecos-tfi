import { Component } from '@angular/core';
import {
  IonTabs,
  IonTabBar,
  IonTabButton,
  IonIcon,
  IonLabel,
} from '@ionic/angular/standalone';
import { desktopViewport } from '../../../core/utils/desktop-viewport.util';
import { addIcons } from 'ionicons';
import { homeOutline, layersOutline } from 'ionicons/icons';

@Component({
  selector: 'app-admin-layout',
  templateUrl: './admin-layout.page.html',
  styleUrls: ['./admin-layout.page.scss'],
  standalone: true,
  imports: [IonTabs, IonTabBar, IonTabButton, IonIcon, IonLabel],
})
export class AdminLayoutPage {
  /** Tab bar sits at the top from the md breakpoint up, at the bottom on phones. */
  readonly isDesktop = desktopViewport();

  constructor() {
    addIcons({ homeOutline, layersOutline });
  }
}
