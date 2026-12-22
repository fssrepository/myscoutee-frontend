import {
  BOOTSTRAP_PROCESS_STEPS as sharedBootstrap, SESSION_PROCESS_STEPS as sharedSession,
  bootstrapStepLookup,
  type BootstrapProcessStage as SharedStage, type BootstrapProcessState as SharedState,
  type BootstrapProcessStep as SharedStep, type BootstrapProcessListener as SharedListener
} from '@fssrepository/myscoutee-base/app/shared/core/base/services/platform/bootstrap.service';

const workspaceSteps = [
  { stage: 'events', percent: 22, label: 'demo.seed.events.loading' },
  { stage: 'contacts', percent: 40, label: 'demo.seed.contacts.preparing' },
  { stage: 'profileExperiences', percent: 43, label: 'demo.seed.experiences.preparing' },
  { stage: 'feedback', percent: 46, label: 'demo.seed.feedback.preparing' },
  { stage: 'ratings', percent: 52, label: 'demo.seed.ratings.loading' },
  { stage: 'assets', percent: 64, label: 'demo.seed.assets.preparing' },
  { stage: 'activityMembers', percent: 82, label: 'demo.seed.members.preparing' },
  { stage: 'communityGroups', percent: 88, label: 'demo.seed.groups.preparing' },
  { stage: 'activityResources', percent: 94, label: 'demo.seed.resources.preparing' },
  { stage: 'ideaPosts', percent: 96, label: 'demo.seed.articles.preparing' },
  { stage: 'adminWorkspaceData', percent: 97, label: 'demo.seed.admin.workspace.preparing' },
  { stage: 'adminHelpLinks', percent: 97, label: 'demo.seed.admin.help.preparing' },
  { stage: 'affinityGraph', percent: 97, label: 'demo.seed.admin.graph.preparing' },
] as const;
const sessionSteps = [
  { stage: 'sessionFeedback', percent: 62, label: 'demo.seed.feedback.preparing' },
] as const;

export type BootstrapProcessStage = SharedStage | (typeof workspaceSteps)[number]['stage'] | (typeof sessionSteps)[number]['stage'];
export type BootstrapProcessState<Stage extends string = BootstrapProcessStage> = SharedState<Stage>;
export type BootstrapProcessStep<Stage extends string = BootstrapProcessStage> = SharedStep<Stage>;
export type BootstrapProcessListener<Stage extends string = BootstrapProcessStage> = SharedListener<Stage>;

function ordered(steps: BootstrapProcessStep[]): readonly BootstrapProcessStep[] {
  return steps.sort((left, right) => left.percent - right.percent);
}

export const BOOTSTRAP_PROCESS_STEPS = ordered([...sharedBootstrap, ...workspaceSteps]);
export const SESSION_PROCESS_STEPS = ordered([...sharedSession, ...sessionSteps]);
export const bootstrapProcessStep = bootstrapStepLookup(BOOTSTRAP_PROCESS_STEPS, SESSION_PROCESS_STEPS);
