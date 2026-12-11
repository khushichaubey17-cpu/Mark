// Capability choices, not assertions that a prospect needs these services.
export const SERVICE_GROUPS = [
  [
    'Websites',
    [
      'Website and conversion',
      'Landing pages',
      'Booking funnel',
      'Website redesign',
      'Website maintenance',
      'Membership websites',
      'Web accessibility improvements',
    ],
  ],
  [
    'Apps and software',
    [
      'Mobile app development',
      'iOS apps',
      'Android apps',
      'Cross-platform apps',
      'Progressive web apps',
      'SaaS development',
      'Customer portals',
      'Internal dashboards',
      'Custom software development',
    ],
  ],
  [
    'E-commerce',
    [
      'E-commerce development',
      'Shopify development',
      'WooCommerce development',
      'Marketplace development',
      'Payment and subscription integrations',
    ],
  ],
  [
    'AI and voice agents',
    [
      'AI integration',
      'AI customer support agents',
      'Voice agents and calling automation',
      'Appointment scheduling agents',
      'Lead qualification agents',
      'Knowledge assistants',
      'Document processing AI',
    ],
  ],
  [
    'Automation and CRM',
    [
      'Workflow automation',
      'CRM setup and integration',
      'Operations automation',
      'API integrations',
      'Lead routing and follow-up',
      'Reporting automation',
    ],
  ],
  [
    'Social media',
    [
      'Social media management',
      'Instagram management',
      'LinkedIn management',
      'Social content production',
      'Short-form video editing',
      'Community management',
      'Social media advertising',
    ],
  ],
  [
    'WhatsApp and business messaging',
    [
      'WhatsApp Business setup',
      'WhatsApp API integrations',
      'WhatsApp customer support',
      'WhatsApp opt-in messaging workflows',
      'Instagram DM automation',
      'Email marketing automation',
      'Business messaging integrations',
    ],
  ],
  [
    'Search and advertising',
    [
      'SEO and local search',
      'Technical SEO',
      'Content and search strategy',
      'Google Business Profile management',
      'Search advertising',
      'Conversion tracking',
    ],
  ],
  [
    'Design and content',
    [
      'Brand identity',
      'UI and UX design',
      'Website copywriting',
      'Product design',
      'Graphic design',
      'Video and creative production',
    ],
  ],
  [
    'Data and infrastructure',
    [
      'Analytics and tracking',
      'Data dashboards',
      'Data integration',
      'Cloud deployment',
      'DevOps and CI/CD',
      'Software maintenance',
    ],
  ],
].map(([label, services]) => ({ label, services }));
export const ALL_SERVICES = SERVICE_GROUPS.flatMap((group) => group.services);
