import { Component, OnDestroy, OnInit, ViewChild, ElementRef, inject } from '@angular/core';
import {
  IonContent,
  IonCard,
  IonIcon,
  IonSpinner,
  IonHeader,
  IonButton,
  NavController,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  businessOutline,
  cubeOutline,
  statsChartOutline,
  peopleOutline,
  cashOutline,
  refreshOutline,
} from 'ionicons/icons';
import { Chart } from 'chart.js/auto';
import { configureChartDefaults } from '../../../core/utils/chart-defaults.util';
import { brandColor } from '../../../core/utils/brand-colors.util';
import { AppFacadeService } from '../../../app-facade.service';
import { HeaderComponent } from '../../../core/components/header/header.component';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';
import { formatArsCurrency } from '../../../core/utils/format.util';

@Component({
  selector: 'app-dashboard',
  templateUrl: './dashboard.page.html',
  styleUrls: ['./dashboard.page.scss'],
  standalone: true,
  imports: [
    IonHeader,
    IonContent,
    IonCard,
    IonIcon,
    IonSpinner,
    IonButton,
    HeaderComponent,
    EmptyStateComponent,
  ],
})
export class DashboardPage implements OnInit, OnDestroy {
  @ViewChild('earningsCanvas') earningsCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('nodeRankingCanvas') nodeRankingCanvas!: ElementRef<HTMLCanvasElement>;
  @ViewChild('consolidationSuccessCanvas') consolidationSuccessCanvas!: ElementRef<HTMLCanvasElement>;

  totalProductos = 0;
  activeProductos = 0;
  totalNodos = 0;
  comisionesAcumuladas = 0;
  totalSales = 0;
  totalSavings = 0;
  isLoadingStats = false;
  loadError: string | null = null;
  hasEarningsData = false;
  hasNodeRankingData = false;
  hasConsolidationData = false;

  readonly formatCurrency = formatArsCurrency;

  private earningsChart?: Chart;
  private nodeRankingChart?: Chart;
  private consolidationSuccessChart?: Chart;
  private chartsTimeout?: ReturnType<typeof setTimeout>;
  private isFirstEnter = true;

  private readonly appFacadeService = inject(AppFacadeService);
  private readonly navCtrl = inject(NavController);

  constructor() {
    configureChartDefaults();
    addIcons({
      businessOutline,
      cubeOutline,
      statsChartOutline,
      peopleOutline,
      cashOutline,
      refreshOutline,
    });
  }

  ngOnInit() {
    this.loadStats();
  }

  ionViewWillEnter() {
    if (this.isFirstEnter) {
      this.isFirstEnter = false;
      return;
    }
    this.loadStats();
  }

  ngOnDestroy() {
    if (this.chartsTimeout) {
      clearTimeout(this.chartsTimeout);
      this.chartsTimeout = undefined;
    }
    this.destroyCharts();
  }

  goToSection(path: string) {
    this.navCtrl.navigateForward(path);
  }

  async loadStats() {
    if (this.isLoadingStats) return;
    this.isLoadingStats = true;
    this.loadError = null;
    try {
      const statsRes = await this.appFacadeService.getAdminDashboardStats();

      if (statsRes.error) {
        this.loadError = statsRes.error.message || 'No se pudieron cargar las métricas de la red.';
        this.destroyCharts();
        return;
      }

      if (statsRes.data) {
        const stats = statsRes.data;
        this.totalProductos = stats.totalProductos ?? 0;
        this.activeProductos = stats.activeProductos ?? this.totalProductos;
        this.totalNodos = stats.totalNodos ?? 0;
        this.comisionesAcumuladas = stats.comisionesAcumuladas ?? 0;
        this.totalSales = stats.totalSales ?? 0;
        this.totalSavings = stats.totalSavings ?? 0;

        this.hasEarningsData =
          !!stats.charts?.earnings?.salesData?.some((v: number) => v > 0) ||
          !!stats.charts?.earnings?.commissionData?.some((v: number) => v > 0);
        this.hasNodeRankingData = !!stats.charts?.nodeRanking?.data?.some((v: number) => v > 0);
        this.hasConsolidationData = !!stats.charts?.consolidationSuccess?.data?.some(
          (v: number) => v > 0,
        );

        if (this.chartsTimeout) {
          clearTimeout(this.chartsTimeout);
        }
        this.chartsTimeout = setTimeout(() => {
          this.createCharts(stats.charts);
        }, 150);
      }
    } catch (e) {
      console.error('Error al cargar estadísticas en dashboard:', e);
      this.loadError = 'No se pudieron cargar las métricas de la red.';
      this.destroyCharts();
    } finally {
      this.isLoadingStats = false;
    }
  }

  private destroyCharts() {
    if (this.earningsChart) {
      this.earningsChart.destroy();
      this.earningsChart = undefined;
    }
    if (this.nodeRankingChart) {
      this.nodeRankingChart.destroy();
      this.nodeRankingChart = undefined;
    }
    if (this.consolidationSuccessChart) {
      this.consolidationSuccessChart.destroy();
      this.consolidationSuccessChart = undefined;
    }
  }

  createCharts(chartsData: any) {
    if (!chartsData) return;

    if (this.earningsCanvas?.nativeElement && chartsData.earnings && this.hasEarningsData) {
      try {
        if (this.earningsChart) this.earningsChart.destroy();
        this.earningsChart = new Chart(this.earningsCanvas.nativeElement, {
          type: 'bar',
          data: {
            labels: chartsData.earnings.labels,
            datasets: [
              {
                label: 'Comisiones de la Red ($)',
                data: chartsData.earnings.commissionData,
                backgroundColor: brandColor('brand'),
                borderRadius: 6,
              },
              {
                label: 'Ventas Totales ($)',
                data: chartsData.earnings.salesData,
                backgroundColor: brandColor('navy'),
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                position: 'top',
                labels: { boxWidth: 12, font: { size: 12, weight: 'bold' } },
              },
            },
            scales: {
              y: { beginAtZero: true, ticks: { font: { size: 12 } } },
              x: { ticks: { font: { size: 12 } } },
            },
          },
        });
      } catch (e) {
        console.error('[AdminDashboard] Error drawing earningsChart:', e);
      }
    }

    if (this.nodeRankingCanvas?.nativeElement && chartsData.nodeRanking && this.hasNodeRankingData) {
      try {
        if (this.nodeRankingChart) this.nodeRankingChart.destroy();
        this.nodeRankingChart = new Chart(this.nodeRankingCanvas.nativeElement, {
          type: 'bar',
          data: {
            labels: chartsData.nodeRanking.labels,
            datasets: [
              {
                label: 'Ventas por Nodo ($)',
                data: chartsData.nodeRanking.data,
                backgroundColor: brandColor('navy'),
                borderRadius: 6,
              },
            ],
          },
          options: {
            indexAxis: 'y',
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { display: false },
            },
            scales: {
              x: { beginAtZero: true, ticks: { font: { size: 12 } } },
              y: { ticks: { font: { size: 12 } } },
            },
          },
        });
      } catch (e) {
        console.error('[AdminDashboard] Error drawing nodeRankingChart:', e);
      }
    }

    if (
      this.consolidationSuccessCanvas?.nativeElement &&
      chartsData.consolidationSuccess &&
      this.hasConsolidationData
    ) {
      try {
        if (this.consolidationSuccessChart) this.consolidationSuccessChart.destroy();
        this.consolidationSuccessChart = new Chart(this.consolidationSuccessCanvas.nativeElement, {
          type: 'doughnut',
          data: {
            labels: chartsData.consolidationSuccess.labels,
            datasets: [
              {
                data: chartsData.consolidationSuccess.data,
                backgroundColor: [brandColor('navy'), brandColor('brand'), brandColor('danger')],
                borderWidth: 1,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: {
                position: 'bottom',
                labels: {
                  boxWidth: 12,
                  font: { size: 12 },
                },
              },
            },
          },
        });
      } catch (e) {
        console.error('[AdminDashboard] Error drawing consolidationSuccessChart:', e);
      }
    }
  }
}
