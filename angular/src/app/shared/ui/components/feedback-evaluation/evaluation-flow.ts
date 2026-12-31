import type { FormFlowModel, AppMenuItem, AppMenuPalette } from '@fssrepository/myscoutee-components';
import { SERVICE_RATING_CRITERIA } from '../../../core/contracts/affinity/rating-snapshot';

export function evaluationFlow(item: {
  id:string; caseTitle:string; providerName:string; serviceTitle?:string|null; serviceImageUrl?:string|null;
}, readOnly:boolean, t:(key:string)=>string): FormFlowModel {
  const title = item.serviceTitle || item.caseTitle;
  return {
    title: t('feedback.list.title'), layout: 'carousel',
    save: readOnly ? null : { label: 'submit.feedback', icon: 'send' },
    summary: readOnly ? { enabled: false } : { title: 'feedback.evaluation.overview.title', subtitle: 'feedback.evaluation.overview.description', icon: 'fact_check' },
    steps: [{
      id: 'service-rating', title: item.providerName,
      subtitle: item.caseTitle, icon: 'home_repair_service', palette: 'gold',
      header: {
        title,
        subtitle: item.providerName,
        imageCard: {
          id: item.id,
          title,
          subtitle: item.providerName,
          detail: item.caseTitle,
          imageUrl: item.serviceImageUrl || '', layout: 'overlay',
          placeholderIcon: 'home_repair_service', placeholderLabel: 'feedback.evaluation.title'
        }
      },
      controls: [
        ...SERVICE_RATING_CRITERIA.criteria.map(c => ({ id: c.id, guideFieldId: `feedback-evaluation-${c.id}`,
          bind: ['criteria', c.id], kind: 'menu' as const, layout: 'wide' as const,
          label: t(c.label), required: true, disabled: readOnly,
          config: {kind: 'inline' as const, layout: 'tabs' as const, panelMode: 'anchored' as const, closeOnSelect: false,
            model: {layout: 'tabs' as const, groups: [{id: `${c.id}-options`, items: options(c.id, readOnly)}]}}
        }))
      ]
    }]
  };
}
function options(criterion: string, readOnly: boolean): AppMenuItem[] {
  const palettes: AppMenuPalette[] = ['red', 'orange', 'slate', 'blue', 'green'];
  return [2, 4, 6, 8, 10].map((score, index) => ({
    id: `${criterion}-${score}`, kind: 'radio', value: score, surface: 'tinted', closeOnSelect: false,
    label: `feedback.evaluation.${criterion}.${score}`, palette: palettes[index], disabled: readOnly
  }));
}
