import type { FormFlowControls, FormFlowControlContext } from '@fssrepository/myscoutee-components';
import { FormFlowPopupStore } from './form-flow-popup.store';

function inputs(context: FormFlowControlContext) {
  return {config: (context.control.config as {model?: unknown} | null)?.model ?? {},
    readOnly: context.disabled, disabled: context.disabled};
}
export const MYSCOUTEE_FORM_FLOW_CONTROLS: FormFlowControls = {
  providers: [FormFlowPopupStore],
  renderers: {
    'group-mode': {
      load: () => import('../../../community-groups-popup/group-mode-input.component').then(m => m.GroupModeInputComponent)
    },
    'game-type': {
      load: () => import('../../../../../../home/components/game-type-input/game-type-input.component').then(m => m.GameTypeInputComponent)
    },
    pricing: {
      load: () => import('../inputs/pricing-editor').then(m => m.PricingEditorInputComponent),
      inputs
    },
    policies: {
      load: () => import('../inputs/policies-input').then(m => m.PoliciesInputComponent),
      inputs: context => ({...inputs(context), enabled: context.enabled}),
      // The dynamic renderer subscribes to the model property on the component instance.
      outputs: {enabled: (context, value) => context.changeEnabled(value === true)}
    }
  }
};
