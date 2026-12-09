import type { SidebarsConfig } from '@docusaurus/plugin-content-docs';

const sidebars: SidebarsConfig = {
  docs: [
    'intro',
    {
      type: 'category',
      label: 'Get started',
      collapsed: false,
      items: ['install', 'connect-agent', 'sources'],
    },
    {
      type: 'category',
      label: 'The app',
      collapsed: false,
      items: ['app/tasks', 'app/sites', 'app/changes', 'app/dashboards', 'app/settings'],
    },
    {
      type: 'category',
      label: 'How it works',
      items: ['concepts/loop', 'concepts/verdicts', 'concepts/task-kinds'],
    },
    'agents',
    {
      type: 'category',
      label: 'Reference',
      items: ['reference/tools', 'reference/responses'],
    },
    'self-hosting',
  ],
};

export default sidebars;
