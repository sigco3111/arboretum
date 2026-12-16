// Ported from ProcThreeTree editor/forest (MIT, SamG-Coder): terrain with
// relief + baked trail, woodland ground material, camera-following grass.
// Adapted: gameplay clearings flatten the relief via a mask, and a shared
// groundHeight() is used by terrain, grass, visitors and planted trees.
import * as T from 'three'
import { groundSettings, groundSample, generateGroundMaps } from '../vendor/treegen/src/ground.js'
import { grassGeometry, grassMaterial, groundMaterial } from '../vendor/treegen/src/grass.js'
import { forestHeight, trailDistance, trailCentre } from '../vendor/treegen/src/forest/plan.js'
import { random } from '../vendor/treegen/src/rules.js'

// ---- gameplay flattening mask -------------------------------------------
// rects: [{x0,z0,x1,z1}] areas that must be near-flat (zones, nursery, gate)
let MASK_RECTS = []
export function setFlattenRects(rects) { MASK_RECTS = rects }
function flattenMask(x, z) {
  let m = 1
  for (const r of MASK_RECTS) {
    const dx = Math.max(r.x0 - x, 0, x - r.x1)
    const dz = Math.max(r.z0 - z, 0, z - r.z1)
    const d = Math.hypot(dx, dz)
    m *= 0.12 + 0.88 * T.MathUtils.smoothstep(d, 0, 16)
  }
  return m
}

let SITE = null
export function setSite(site) { SITE = site }
export function groundHeight(x, z) {
  if (!SITE) return 0
  return forestHeight(SITE, x, z) * flattenMask(x, z)
}
export const trailX = (z) => (SITE ? trailCentre(SITE, z) : 0)

export function defaultGround(plan) {
  const seed = Math.floor(plan.config.seed / 100) + 321
  const scale = Math.min(plan.site.spacing, plan.site.plantHeight)
  return groundSettings({
    preset: 'woodland',
    seed,
    size: scale < 0.75 ? 2 : 4,
    patchiness: 0.55,
    density: 86,
    height: T.MathUtils.clamp(scale * 0.24, 0.035, 0.21),
    width: T.MathUtils.clamp(scale * 0.022, 0.003, 0.014),
  })
}

function terrainMaterial(p) {
  const maps = generateGroundMaps(p)
  const ground = groundMaterial(maps, true)
  const dirt = generateGroundMaps({ ...p, density: 0 }, 256)
  for (const t of [maps.albedo, maps.normal, dirt.albedo, dirt.orm]) t.anisotropy = 4
  const snow = ground.userData.snow = { value: 0 }
  const wet = ground.userData.wet = { value: 0 }
  ground.onBeforeCompile = (shader) => {
    shader.uniforms.groundSnow = snow
    shader.uniforms.groundWet = wet
    shader.uniforms.trailMap = { value: dirt.albedo }
    shader.uniforms.grainMap = { value: dirt.orm }
    shader.vertexShader =
      'attribute float trail; varying float vTrail;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvTrail=trail;')
    shader.fragmentShader =
      'varying float vTrail; uniform sampler2D trailMap, grainMap; uniform float groundSnow, groundWet;\n' +
      shader.fragmentShader.replace(
        '#include <map_fragment>',
        `#include <map_fragment>
      float grain=texture2D(grainMap,vMapUv*8.).a;
      diffuseColor.rgb=mix(diffuseColor.rgb,texture2D(trailMap,vMapUv).rgb*1.29,vTrail)
        * clamp(1.+(grain-.45)*2.1,.5,1.58);
      diffuseColor.rgb *= 1. - groundWet * .23;
      float coverage = smoothstep(.15,.78,groundSnow + .35*(grain - .45)) * (1. - .30*vTrail);
      diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.77,.84,.91),coverage);
    `,
      )
  }
  return ground
}

function contactDistances(site, instances, position, segments) {
  const distances = new Float32Array(position.count).fill(site.spacing ** 2)
  const step = (site.radius * 6) / segments
  const reach = site.spacing / step
  for (const { x, z } of instances) {
    const cx = x / step + segments / 2,
      cz = z / step + segments / 2
    for (let row = Math.ceil(cz - reach); row <= cz + reach; row++)
      for (let col = Math.ceil(cx - reach); col <= cx + reach; col++) {
        const i = row * (segments + 1) + col
        distances[i] = Math.min(distances[i], (position.getX(i) - x) ** 2 + (position.getZ(i) - z) ** 2)
      }
  }
  return distances
}

export function terrain({ site, instances }, rng, p) {
  const { radius, spacing, trailWidth } = site
  const segments = 220
  const geometry = new T.PlaneGeometry(radius * 6, radius * 6, segments, segments).rotateX(-Math.PI / 2)
  const { position } = geometry.attributes
  const distances = contactDistances(site, instances, position, segments)
  const colours = new T.BufferAttribute(new Float32Array(position.count * 3), 3)
  const trail = new T.BufferAttribute(new Float32Array(position.count), 1)
  const c = new T.Color()
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i),
      z = position.getZ(i)
    position.setY(i, groundHeight(x, z) - Math.min(0.032, spacing * 0.014))
    const d = distances[i] / spacing ** 2
    const shade = 0.54 + 0.46 * Math.min(1, d * 3) - 0.38 * Math.exp(-d * 55)
    const path = trailDistance(site, x, z)
    const patch = 0.38 + 0.24 * Math.sin(x * 0.65 + Math.cos(z * 0.71)) + 0.15 * Math.cos(x + z * 0.37)
    geometry.attributes.uv.setXY(i, x / p.size + 0.5, 0.5 - z / p.size)
    trail.setX(
      i,
      trailWidth
        ? 1 - T.MathUtils.smoothstep(path, trailWidth * 0.46, trailWidth * (0.95 + rng() * 0.32))
        : 0,
    )
    c.setRGB(0.86 + 0.28 * patch, 1.06 - 0.14 * patch, 0.86 + 0.15 * patch)
    c.multiplyScalar(shade * (0.75 + rng() * 0.45))
    colours.setXYZ(i, c.r, c.g, c.b)
  }
  geometry.setAttribute('color', colours)
  geometry.computeVertexNormals()
  geometry.setAttribute('trail', trail)
  const mesh = new T.Mesh(geometry, terrainMaterial(p))
  mesh.receiveShadow = true
  mesh.name = 'Ground'
  return mesh
}

export function grassField({ site }, p) {
  const field = new T.Group()
  field.userData.snow = 0
  const matrix = new T.Matrix4(),
    color = new T.Color(),
    sample = {}
  const short = p.height < 0.13
  const bands = [
    [0, 4, short ? 4 : 2, 'mobile'],
    [4, 16, 1, 'mobile'],
  ]
  const soilY = Math.min(0.032, site.spacing * 0.014)
  for (const [inner, outer, frequency, quality] of bands) {
    const d = Math.ceil(outer * frequency) + 2
    const geometry = grassGeometry({ ...p, quality, seed: (p.seed + d) % 1000000 }, true)
    const mat = grassMaterial(p, true)
    const batch = new T.InstancedMesh(geometry, mat, (2 * d + 1) ** 2)
    batch.frustumCulled = false
    batch.instanceMatrix.setUsage(T.DynamicDrawUsage)
    batch.setColorAt(0, color)
    batch.instanceColor.setUsage(T.DynamicDrawUsage)
    let lastX, lastZ
    batch.place = (cx, cz) => {
      if (lastX === cx && lastZ === cz) return
      lastX = cx
      lastZ = cz
      let count = 0
      for (let j = -d; j <= d; j++)
        for (let i = -d; i <= d; i++) {
          const gx = i + Math.round(cx * frequency),
            gz = j + Math.round(cz * frequency)
          const seed = (Math.imul(gx, 73856093) ^ Math.imul(gz, 19349663) ^ p.seed) >>> 0
          const rand = random(seed)
          const x = (gx + rand() - 0.5) / frequency,
            z = (gz + rand() - 0.5) / frequency
          const distance = (x - cx) ** 2 + (z - cz) ** 2
          if (
            distance < inner ** 2 ||
            distance >= outer ** 2 ||
            Math.abs(x) > site.radius * 1.48 ||
            Math.abs(z) > site.radius * 1.48
          )
            continue
          if (trailDistance(site, x, z) < site.trailWidth * (0.79 + rand() * 0.28)) continue
          groundSample(p, x / p.size + 0.5, 0.5 - z / p.size, sample)
          if (rand() >= sample.cover * Math.sqrt(p.density / 150)) continue
          const y = groundHeight(x, z) - soilY - 0.008
          const scale = 1 + (sample.vigor - 0.48 + rand() * 0.5 - 0.25) * p.variation
          const width = (inner ? 2.55 : 1.58) * (0.68 + rand() * 0.58)
          matrix.makeRotationY(6.283185 * rand())
          const m = matrix.elements
          m[0] *= width
          m[2] *= width
          m[5] = scale
          m[8] *= width
          m[10] *= width
          batch.setMatrixAt(count, matrix.setPosition(x, y, z))
          const tint = 0.83 + rand() * 0.39
          const dry = sample.dry - p.dryness
          batch.setColorAt(
            count++,
            color.setRGB(tint * (1 + 0.7 * dry), tint * (1 - 0.16 * dry), tint * (1 - 0.25 * dry)),
          )
        }
      batch.count = count
      batch.instanceMatrix.needsUpdate = batch.instanceColor.needsUpdate = true
    }
    field.add(batch)
  }
  field.update = (camera, time, wind) => {
    const { x, y, z } = camera.position
    field.visible = field.userData.snow < 0.65 && Math.abs(y - groundHeight(x, z)) < 16
    if (!field.visible) return
    for (const batch of field.children) {
      batch.place(Math.round(x), Math.round(z))
      batch.material.updateWind(time, p.wind * wind)
    }
  }
  return field
}
