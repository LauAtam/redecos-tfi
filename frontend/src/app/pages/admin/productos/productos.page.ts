import { Component, OnInit, OnDestroy, inject, ViewChild, ElementRef } from '@angular/core';
import { Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged } from 'rxjs/operators';
import {
  AbstractControl,
  FormBuilder,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import {
  IonContent,
  IonHeader,
  IonTitle,
  IonToolbar,
  IonButtons,
  IonItem,
  IonLabel,
  IonInput,
  IonButton,
  IonIcon,
  IonSpinner,
  IonCard,
  IonTextarea,
  IonThumbnail,
  IonModal,
  IonFab,
  IonFabButton,
  IonSelect,
  IonSelectOption,
  IonSearchbar,
  IonChip,
  IonInfiniteScroll,
  IonInfiniteScrollContent,
} from '@ionic/angular/standalone';
import { addIcons } from 'ionicons';
import {
  cubeOutline,
  readerOutline,
  addOutline,
  checkmarkOutline,
  trashOutline,
  closeOutline,
} from 'ionicons/icons';
import { AppFacadeService } from '../../../app-facade.service';
import { Producto, Categoria } from '../../../core/models/auth.models';
import { ConfirmService } from '../../../core/services/confirm.service';
import { ToastService } from '../../../core/services/toast.service';
import { HeaderComponent } from '../../../core/components/header/header.component';
import { EmptyStateComponent } from '../../../core/components/empty-state/empty-state.component';
import { StockBadgeClassPipe } from '../../../core/pipes/stock-badge-class.pipe';
import { formatArsCurrency, formatProductName } from '../../../core/utils/format.util';

function retailPriceGtePriceValidator(group: AbstractControl): ValidationErrors | null {
  const price = group.get('price')?.value;
  const retail = group.get('retail_price')?.value;
  if (
    price === null ||
    price === undefined ||
    price === '' ||
    retail === null ||
    retail === undefined ||
    retail === ''
  ) {
    return null;
  }
  const numPrice = Number(price);
  const numRetail = Number(retail);
  if (!Number.isFinite(numPrice) || !Number.isFinite(numRetail)) {
    return null;
  }
  return numRetail < numPrice ? { retailBelowPrice: true } : null;
}

@Component({
  selector: 'app-productos',
  templateUrl: './productos.page.html',
  styleUrls: ['./productos.page.scss'],
  standalone: true,
  imports: [
    ReactiveFormsModule,
    IonContent,
    IonHeader,
    IonTitle,
    IonToolbar,
    IonButtons,
    IonItem,
    IonLabel,
    IonInput,
    IonButton,
    IonIcon,
    IonSpinner,
    IonCard,
    IonTextarea,
    IonThumbnail,
    IonModal,
    IonFab,
    IonFabButton,
    IonSelect,
    IonSelectOption,
    IonSearchbar,
    IonChip,
    IonInfiniteScroll,
    IonInfiniteScrollContent,
    HeaderComponent,
    EmptyStateComponent,
    StockBadgeClassPipe,
  ],
})
export class ProductosPage implements OnInit, OnDestroy {
  @ViewChild('csvFileInput') csvFileInput!: ElementRef<HTMLInputElement>;
  @ViewChild(IonModal) detailModal?: IonModal;

  private searchSubject = new Subject<string>();
  private searchSub: Subscription | null = null;

  productoForm: FormGroup;
  isLoading = false;
  isImportingCsv = false;
  isSaving = false;
  showForm = false;
  isEditing = false;
  editingProductId: string | null = null;
  selectedProduct: Producto | null = null;
  isDetailModalOpen = false;
  errorMessage: string | null = null;
  loadError: string | null = null;
  productos: Producto[] = [];
  categorias: Categoria[] = [];

  rawSearch = '';
  searchQuery = '';
  selectedCategoryId: string | null = null;
  currentPage = 1;
  limit = 20;
  hasMoreProducts = true;

  private readonly fb = inject(FormBuilder);
  private readonly appFacadeService = inject(AppFacadeService);
  private readonly toastService = inject(ToastService);
  private readonly confirmService = inject(ConfirmService);

  readonly formatProductName = formatProductName;
  readonly formatPrice = formatArsCurrency;

  constructor() {
    addIcons({
      cubeOutline,
      readerOutline,
      addOutline,
      checkmarkOutline,
      trashOutline,
      closeOutline,
    });

    this.productoForm = this.fb.group(
      {
        name: ['', [Validators.required, Validators.minLength(3)]],
        description: ['', [Validators.maxLength(200)]],
        price: [null, [Validators.required, Validators.min(0.01)]],
        bulk_size: [null, [Validators.required, Validators.min(1), Validators.pattern(/^\d+$/)]],
        image_url: ['', [Validators.pattern(/https?:\/\/.+/)]],
        category_id: [null],
        retail_price: [null, [Validators.min(0.01)]],
        stock: [0, [Validators.required, Validators.min(0), Validators.pattern(/^\d+$/)]],
      },
      { validators: retailPriceGtePriceValidator },
    );
  }

  get hasActiveFilters(): boolean {
    return Boolean(this.searchQuery || this.selectedCategoryId);
  }

  get showMinSearchHint(): boolean {
    const trimmed = this.rawSearch.trim();
    return trimmed.length > 0 && trimmed.length < 3;
  }

  ngOnInit() {
    this.loadCategorias();
    this.loadProductos();

    this.searchSub = this.searchSubject
      .pipe(debounceTime(300), distinctUntilChanged())
      .subscribe((term) => {
        const trimmed = term.trim();
        if (trimmed.length === 0 || trimmed.length >= 3) {
          this.searchQuery = trimmed;
          this.loadProductos();
        }
      });
  }

  ngOnDestroy() {
    this.searchSub?.unsubscribe();
  }

  async loadCategorias() {
    const { data, error } = await this.appFacadeService.getCategorias();
    if (!error && data) {
      this.categorias = data;
    }
  }

  async loadProductos(append = false) {
    if (!append) {
      this.currentPage = 1;
      this.hasMoreProducts = true;
      this.loadError = null;
      this.isLoading = true;
    }

    const { data, error } = await this.appFacadeService.getProductos({
      search: this.searchQuery || undefined,
      categoryId: this.selectedCategoryId || undefined,
      page: this.currentPage,
      limit: this.limit,
      onlyWithStock: false,
    });

    if (!append) {
      this.isLoading = false;
    }

    if (error) {
      if (append) {
        this.toastService.showError(error.message);
      } else {
        this.loadError = error.message;
        this.errorMessage = error.message;
      }
    } else {
      const newProducts = data || [];
      if (append) {
        this.productos = [...this.productos, ...newProducts];
      } else {
        this.productos = newProducts;
      }

      if (newProducts.length < this.limit) {
        this.hasMoreProducts = false;
      }
    }
  }

  selectCategory(catId: string | null) {
    this.selectedCategoryId = catId;
    this.loadProductos();
  }

  clearFilters() {
    this.rawSearch = '';
    this.searchQuery = '';
    this.selectedCategoryId = null;
    this.loadProductos();
  }

  onSearch(event: any) {
    const val = event?.target?.value ?? '';
    this.rawSearch = val;
    this.searchSubject.next(val);
  }

  async loadMore(event: any) {
    this.currentPage++;
    await this.loadProductos(true);
    event.target.complete();
  }

  toggleForm(show: boolean) {
    this.showForm = show;
    if (!show) {
      this.isEditing = false;
      this.editingProductId = null;
      this.errorMessage = null;
      this.productoForm.reset({ stock: 0 });
    }
  }

  onEditProduct(prod: Producto) {
    this.isEditing = true;
    this.editingProductId = prod.id || null;
    this.errorMessage = null;
    this.productoForm.patchValue({
      name: prod.name,
      description: prod.description || '',
      price: prod.price,
      bulk_size: prod.bulk_size,
      image_url: prod.image_url || '',
      category_id: prod.category_id || null,
      retail_price: prod.retail_price ?? null,
      stock: prod.stock ?? 0,
    });
    this.showForm = true;
  }

  async onDeleteProduct(prod: Producto) {
    if (!prod.id) return;

    const confirmed = await this.confirmService.confirm({
      header: 'Confirmar eliminación',
      message: `¿Estás seguro de que querés eliminar el producto "${prod.name}" del catálogo? Esta acción no se puede deshacer.`,
      confirmText: 'Eliminar',
      cancelText: 'Cancelar',
      destructive: true,
    });
    if (!confirmed) return;

    this.isLoading = true;
    const { success, error } = await this.appFacadeService.deleteProducto(prod.id);
    this.isLoading = false;

    if (error) {
      this.toastService.showError(error.message);
    } else if (success) {
      this.productos = this.productos.filter((p) => p.id !== prod.id);
      this.toastService.showSuccess(`Producto "${prod.name}" eliminado correctamente.`);
    }
  }

  async onSubmit() {
    if (this.productoForm.invalid) {
      this.productoForm.markAllAsTouched();
      return;
    }

    if (this.isEditing && this.editingProductId) {
      await this.onUpdateProduct();
    } else {
      await this.onCreateProducto();
    }
  }

  async onCreateProducto() {
    this.isSaving = true;
    this.errorMessage = null;

    const newProducto: Producto = this.productoForm.value;
    const { data, error } = await this.appFacadeService.createProducto(newProducto);

    this.isSaving = false;

    if (error) {
      this.errorMessage = error.message;
      this.toastService.showError(error.message);
    } else {
      if (this.hasActiveFilters) {
        await this.loadProductos();
      } else if (data) {
        this.productos.unshift(data);
      }
      this.toastService.showSuccess(`Producto "${newProducto.name}" cargado correctamente.`);
      this.toggleForm(false);
    }
  }

  async onUpdateProduct() {
    this.isSaving = true;
    this.errorMessage = null;

    const updatedData: Partial<Producto> = this.productoForm.value;
    const { data, error } = await this.appFacadeService.updateProducto(
      this.editingProductId!,
      updatedData,
    );

    this.isSaving = false;

    if (error) {
      this.errorMessage = error.message;
      this.toastService.showError(error.message);
    } else {
      if (data) {
        const index = this.productos.findIndex((p) => p.id === this.editingProductId);
        if (index !== -1) {
          this.productos[index] = data;
        }
      }
      this.toastService.showSuccess(`Producto "${updatedData.name}" actualizado correctamente.`);
      this.toggleForm(false);
    }
  }

  showProductDetail(prod: Producto) {
    this.selectedProduct = prod;
    this.isDetailModalOpen = true;
  }

  closeProductDetail() {
    if (this.detailModal) {
      void this.detailModal.dismiss();
    } else {
      this.onDetailModalDismiss();
    }
  }

  onDetailModalDismiss() {
    this.isDetailModalOpen = false;
    this.selectedProduct = null;
  }

  editProductFromDetail() {
    if (this.selectedProduct) {
      const prod = this.selectedProduct;
      this.onDetailModalDismiss();
      this.onEditProduct(prod);
    }
  }

  deleteProductFromDetail() {
    if (this.selectedProduct) {
      const prod = this.selectedProduct;
      this.onDetailModalDismiss();
      void this.onDeleteProduct(prod);
    }
  }

  triggerCsvUpload() {
    this.csvFileInput.nativeElement.click();
  }

  async onCsvFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;

    const file = input.files[0];
    this.isImportingCsv = true;
    this.errorMessage = null;

    const { data, error } = await this.appFacadeService.importCatalog(file);

    input.value = '';
    this.isImportingCsv = false;

    if (error) {
      this.toastService.showError(error.message);
    } else if (data) {
      this.toastService.showSuccess(
        `Importación exitosa: se crearon/actualizaron ${data.importedCount} productos y ${data.categoriesCreated} categorías.`,
      );
      this.loadCategorias();
      this.loadProductos();
    }
  }

  get f() {
    return this.productoForm.controls;
  }
}
