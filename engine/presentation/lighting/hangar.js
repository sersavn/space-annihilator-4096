import * as T from 'three'

export function hangarLights() {
  const key = new T.DirectionalLight(0xfff3dd,2.25)
  key.position.set(-4,6,-3)
  const rim = new T.DirectionalLight(0x77ceff,2.7)
  rim.position.set(2,2,5)
  return [new T.HemisphereLight(0xe2edff,0x607799,1.6), key, rim]
}
