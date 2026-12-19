import type { PluginType, WidgetProps } from '../../types'
import { AlertLogWidget } from './AlertLogWidget'
import { AuroraOvalWidget } from './AuroraOvalWidget'
import { ImfBzWidget } from './ImfBzWidget'
import { KpIndexWidget } from './KpIndexWidget'
import { SatHealthWidget } from './SatHealthWidget'
import { SolarWindWidget } from './SolarWindWidget'
import { XrayFluxWidget } from './XrayFluxWidget'

export function WidgetRenderer({ type, ...props }: WidgetProps & { type: PluginType }) {
  switch (type) {
    case 'solar-wind':
      return <SolarWindWidget {...props} />
    case 'imf-bz':
      return <ImfBzWidget {...props} />
    case 'kp-index':
      return <KpIndexWidget {...props} />
    case 'aurora-oval':
      return <AuroraOvalWidget {...props} />
    case 'xray-flux':
      return <XrayFluxWidget {...props} />
    case 'sat-health':
      return <SatHealthWidget {...props} />
    case 'alert-log':
      return <AlertLogWidget {...props} />
    default:
      return null
  }
}
