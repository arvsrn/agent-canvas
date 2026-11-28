import atlasBody from "./atlas.wgsl?raw"
import flatBody from "./flat.wgsl?raw"
import gridBody from "./grid.wgsl?raw"
import imageBody from "./image.wgsl?raw"
import mip from "./mip.wgsl?raw"
import rectBody from "./rect.wgsl?raw"
import view from "./view.wgsl?raw"

export const RECT_WGSL = `${view}\n${rectBody}`
export const FLAT_WGSL = `${view}\n${flatBody}`
export const ATLAS_WGSL = `${view}\n${atlasBody}`
export const IMAGE_WGSL = `${view}\n${imageBody}`
export const GRID_WGSL = `${view}\n${gridBody}`
export const MIP_WGSL = mip
