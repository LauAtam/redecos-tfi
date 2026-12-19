import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { AppFacadeService } from './app-facade.service';
import { AuthService } from './core/services/auth.service';
import { BuyGroupService } from './core/services/buy-group.service';
import { NodeService } from './core/services/node.service';
import { ProductService } from './core/services/product.service';
import { StatsService } from './core/services/stats.service';
import { Nodo, Producto, Profile } from './core/models/auth.models';

const getMockProfile = (overrides: Partial<Profile> = {}): Profile => ({
  id: 'u-1',
  email: 'vecino@redeco.test',
  first_name: 'Ana',
  last_name: 'Gómez',
  role: 'CLIENTE',
  ...overrides,
});

const getMockNodo = (overrides: Partial<Nodo> = {}): Nodo => ({
  id: 'node-1',
  name: 'Nodo Centro',
  address: 'Av. Colón 100',
  manager_name: 'Juan',
  ...overrides,
});

const getMockProducto = (overrides: Partial<Producto> = {}): Producto => ({
  id: 'prod-1',
  name: 'Fideos',
  price: 1200,
  bulk_size: 10,
  ...overrides,
});

describe('AppFacadeService', () => {
  let facade: AppFacadeService;
  let authSpy: jasmine.SpyObj<AuthService>;
  let nodeSpy: jasmine.SpyObj<NodeService>;
  let productSpy: jasmine.SpyObj<ProductService>;
  let buyGroupSpy: jasmine.SpyObj<BuyGroupService>;
  let statsSpy: jasmine.SpyObj<StatsService>;
  let currentUserSubject: BehaviorSubject<Profile | null>;
  let authInitializedSubject: BehaviorSubject<boolean>;

  beforeEach(() => {
    const profile = getMockProfile();
    currentUserSubject = new BehaviorSubject<Profile | null>(profile);
    authInitializedSubject = new BehaviorSubject<boolean>(true);

    authSpy = jasmine.createSpyObj<AuthService>(
      'AuthService',
      [
        'register',
        'login',
        'getUserProfile',
        'updateProfile',
        'logout',
        'getSession',
        'verifyOtp',
        'resendOtp',
        'listSavedCards',
        'addSavedCard',
        'deleteSavedCard',
        'requestAccountDeletion',
      ],
      {
        currentUser$: currentUserSubject.asObservable(),
        currentUser: signal<Profile | null>(profile).asReadonly(),
        userRole: signal<string | null>('CLIENTE'),
        authInitialized$: authInitializedSubject.asObservable(),
        authInitialized: signal<boolean>(true),
        currentUserValue: profile,
      },
    );

    nodeSpy = jasmine.createSpyObj<NodeService>('NodeService', [
      'getNodos',
      'createNodo',
      'updateNodo',
      'deleteNodo',
      'generateWithdrawalOtp',
      'getClientPendingOrders',
      'getReadyOrders',
      'confirmDelivery',
    ]);

    productSpy = jasmine.createSpyObj<ProductService>('ProductService', [
      'getProductos',
      'getCategorias',
      'createProducto',
      'updateProducto',
      'deleteProducto',
      'importCatalog',
    ]);

    buyGroupSpy = jasmine.createSpyObj<BuyGroupService>('BuyGroupService', [
      'getActiveBuyGroups',
      'joinOrCreateBuyGroup',
      'getMyOrders',
      'listBuyGroups',
      'updateBuyGroupStatus',
      'consolidateBuyGroups',
    ]);

    statsSpy = jasmine.createSpyObj<StatsService>('StatsService', [
      'getNodeDashboardStats',
      'getAdminDashboardStats',
      'getClientSavingsStats',
    ]);

    TestBed.configureTestingModule({
      providers: [
        AppFacadeService,
        { provide: AuthService, useValue: authSpy },
        { provide: NodeService, useValue: nodeSpy },
        { provide: ProductService, useValue: productSpy },
        { provide: BuyGroupService, useValue: buyGroupSpy },
        { provide: StatsService, useValue: statsSpy },
      ],
    });

    facade = TestBed.inject(AppFacadeService);
  });

  it('should expose auth state and delegate auth and card methods', () => {
    expect(facade.currentUserValue?.id).toBe('u-1');

    facade.register('a@b.com', 'Secret123!', 'Ana', 'Gómez');
    facade.login('a@b.com', 'Secret123!');
    facade.getUserProfile('u-1');
    facade.updateProfile({ first_name: 'Ana' });
    facade.logout();
    facade.getSession();
    facade.verifyOtp('a@b.com', '123456');
    facade.resendOtp('a@b.com');
    facade.listSavedCards();
    facade.addSavedCard('tok-1');
    facade.deleteSavedCard('card-1');
    facade.requestAccountDeletion('reason');

    expect(authSpy.register).toHaveBeenCalledWith('a@b.com', 'Secret123!', 'Ana', 'Gómez');
    expect(authSpy.login).toHaveBeenCalledWith('a@b.com', 'Secret123!');
    expect(authSpy.getUserProfile).toHaveBeenCalledWith('u-1');
    expect(authSpy.updateProfile).toHaveBeenCalledWith({ first_name: 'Ana' });
    expect(authSpy.logout).toHaveBeenCalled();
    expect(authSpy.getSession).toHaveBeenCalled();
    expect(authSpy.verifyOtp).toHaveBeenCalledWith('a@b.com', '123456');
    expect(authSpy.resendOtp).toHaveBeenCalledWith('a@b.com');
    expect(authSpy.listSavedCards).toHaveBeenCalled();
    expect(authSpy.addSavedCard).toHaveBeenCalledWith('tok-1');
    expect(authSpy.deleteSavedCard).toHaveBeenCalledWith('card-1');
    expect(authSpy.requestAccountDeletion).toHaveBeenCalledWith('reason');
  });

  it('should delegate node and delivery methods', () => {
    const nodo = getMockNodo();
    const deliveryDto = { profileId: 'u-1', otp: '123456', orderIds: ['o-1'] };

    facade.getNodos();
    facade.createNodo(nodo);
    facade.updateNodo('node-1', { name: 'Updated' });
    facade.deleteNodo('node-1');
    facade.generateWithdrawalOtp();
    facade.getClientPendingOrders('u-1', 'node-1');
    facade.getReadyOrders('node-1');
    facade.confirmDelivery(deliveryDto);

    expect(nodeSpy.getNodos).toHaveBeenCalled();
    expect(nodeSpy.createNodo).toHaveBeenCalledWith(nodo);
    expect(nodeSpy.updateNodo).toHaveBeenCalledWith('node-1', { name: 'Updated' });
    expect(nodeSpy.deleteNodo).toHaveBeenCalledWith('node-1');
    expect(nodeSpy.generateWithdrawalOtp).toHaveBeenCalled();
    expect(nodeSpy.getClientPendingOrders).toHaveBeenCalledWith('u-1', 'node-1');
    expect(nodeSpy.getReadyOrders).toHaveBeenCalledWith('node-1');
    expect(nodeSpy.confirmDelivery).toHaveBeenCalledWith(deliveryDto);
  });

  it('should delegate product, buy-group, and stats methods', () => {
    const producto = getMockProducto();
    const file = new File(['a,b'], 'cat.csv');
    const joinDto = {
      productId: 'prod-1',
      quantity: 2,
      nodeId: 'node-1',
      paymentToken: 'ptok',
      paymentMethodId: 'visa',
      cardholderEmail: 'a@b.com',
    };

    facade.getProductos({ search: 'fid' });
    facade.getCategorias();
    facade.createProducto(producto);
    facade.updateProducto('prod-1', { price: 1500 });
    facade.deleteProducto('prod-1');
    facade.importCatalog(file);
    facade.getActiveBuyGroups('node-1');
    facade.joinOrCreateBuyGroup(joinDto);
    facade.getMyOrders();
    facade.listBuyGroups({ status: 'OPEN' });
    facade.updateBuyGroupStatus('grp-1', 'SHIPPED');
    facade.consolidateBuyGroups({ nodeId: 'node-1' });
    facade.getNodeDashboardStats('node-1');
    facade.getAdminDashboardStats();
    facade.getClientSavingsStats();

    expect(productSpy.getProductos).toHaveBeenCalledWith({ search: 'fid' });
    expect(productSpy.getCategorias).toHaveBeenCalled();
    expect(productSpy.createProducto).toHaveBeenCalledWith(producto);
    expect(productSpy.updateProducto).toHaveBeenCalledWith('prod-1', { price: 1500 });
    expect(productSpy.deleteProducto).toHaveBeenCalledWith('prod-1');
    expect(productSpy.importCatalog).toHaveBeenCalledWith(file);
    expect(buyGroupSpy.getActiveBuyGroups).toHaveBeenCalledWith('node-1');
    expect(buyGroupSpy.joinOrCreateBuyGroup).toHaveBeenCalledWith(joinDto);
    expect(buyGroupSpy.getMyOrders).toHaveBeenCalled();
    expect(buyGroupSpy.listBuyGroups).toHaveBeenCalledWith({ status: 'OPEN' });
    expect(buyGroupSpy.updateBuyGroupStatus).toHaveBeenCalledWith('grp-1', 'SHIPPED');
    expect(buyGroupSpy.consolidateBuyGroups).toHaveBeenCalledWith({ nodeId: 'node-1' });
    expect(statsSpy.getNodeDashboardStats).toHaveBeenCalledWith('node-1');
    expect(statsSpy.getAdminDashboardStats).toHaveBeenCalled();
    expect(statsSpy.getClientSavingsStats).toHaveBeenCalled();
  });
});
