import { ApplicationInitStatus, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideNxsSatoriIllustrations } from './provide-nxs-satori-illustrations';

describe('provideNxsSatoriIllustrations', () => {
  it('provides Satori’s illustration resolver, and an application can start with it', async () => {
    const providers = provideNxsSatoriIllustrations();
    expect(providers).toBeDefined();

    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), providers],
    });

    // The resolver is added by an application initializer, which must run without error.
    await expect(TestBed.inject(ApplicationInitStatus).donePromise).resolves.toBeUndefined();
  });
});
