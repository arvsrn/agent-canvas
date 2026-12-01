export type RGBA = [number, number, number, number]

export type AtlasBatch<P> = {
  page: P
  first: number
  count: number
}

export type DrawCommand<P, D> = {
  width: number
  height: number
  view: Float32Array
  background: RGBA
  placeholder: RGBA
  rects: Float32Array
  rectCount: number
  flats: Float32Array
  flatCount: number
  atlasData: Float32Array
  atlasCount: number
  atlasBatches: AtlasBatch<P>[]
  imageData: Float32Array
  dedicatedDraws: D[]
  grid: boolean
}

export type SlotUpload<P> = {
  page: P
  x: number
  y: number
}

export interface GpuBackend<P = unknown, D = unknown> {
  readonly kind: "webgpu" | "webgl2"
  readonly maxTextureDim: number
  onLost: () => void
  createPage(size: number, levels: number): P
  destroyPage(page: P): void
  uploadAtlasSlot(page: P, x: number, y: number, slot: number, bitmap: ImageBitmap): void
  mipAtlasSlots(slotSize: number, levels: number, slots: SlotUpload<P>[]): void
  createDedicated(bitmap: ImageBitmap): { handle: D; bytes: number }
  destroyDedicated(handle: D): void
  render(cmd: DrawCommand<P, D>): number
  destroy(): void
}
