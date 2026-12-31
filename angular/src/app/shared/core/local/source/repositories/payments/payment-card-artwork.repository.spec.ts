import { TestBed } from '@angular/core/testing';
import { WorkspaceLocalMemoryDb } from '../../../../common/workspace.db';
import { LocalPaymentCardArtworkRepository } from './payment-card-artwork.repository';

describe('LocalPaymentCardArtworkRepository', () => {
  function svg(blob: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsText(blob);
    });
  }

  function artwork() {
    const db = {
      whenReady: vi.fn().mockResolvedValue(undefined),
      readIndexedDbTableEntry: vi.fn(),
      writeIndexedDbTableEntry: vi.fn().mockResolvedValue(undefined)
    };
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:art');
    TestBed.configureTestingModule({ providers: [{ provide: WorkspaceLocalMemoryDb, useValue: db }] });
    return { repository: TestBed.inject(LocalPaymentCardArtworkRepository), create, db };
  }

  afterEach(() => {
    TestBed.resetTestingModule();
    vi.restoreAllMocks();
  });

  it('shares one load and one object URL for cards with the same design', async () => {
    const { repository, create, db } = artwork();
    const urls = await Promise.all([repository.resolveUrl(' emerald '), repository.resolveUrl('emerald')]);
    expect(urls).toEqual(['blob:art', 'blob:art']);
    expect(await repository.resolveUrl('emerald')).toBe('blob:art');
    expect(db.readIndexedDbTableEntry).toHaveBeenCalledExactlyOnceWith('mediaImage:payment-card-artwork:emerald');
    expect(db.writeIndexedDbTableEntry).toHaveBeenCalledOnce();
    expect(create).toHaveBeenCalledOnce();
    const entry = db.writeIndexedDbTableEntry.mock.calls[0][1];
    expect(entry).toMatchObject({ key: 'emerald', contentType: 'image/svg+xml' });
    expect(await svg(entry.blob)).toContain('id="g-emerald"');
  });

  it('retries failed reads and reuses stored artwork without writing it back', async () => {
    const { repository, create, db } = artwork();
    const blob = new Blob(['image']);
    db.readIndexedDbTableEntry.mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ blob });
    await expect(repository.resolveUrl('coral')).rejects.toThrow('offline');
    expect(await repository.resolveUrl('coral')).toBe('blob:art');
    expect(create).toHaveBeenCalledExactlyOnceWith(blob);
    expect(db.writeIndexedDbTableEntry).not.toHaveBeenCalled();
  });

  it('uses a safe fallback for a missing palette', async () => {
    const { repository, db } = artwork();
    await repository.resolveUrl('???');
    await repository.resolveUrl('constructor');
    expect(db.writeIndexedDbTableEntry).toHaveBeenCalledTimes(2);
    const entry = db.writeIndexedDbTableEntry.mock.calls[0][1];
    expect(await svg(entry.blob)).toContain('id="g-card"');
  });
});
