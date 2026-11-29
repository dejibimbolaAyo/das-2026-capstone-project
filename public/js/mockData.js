
export const mockEvents = [
  {
    id: 'event-001',
    title: 'Tech Innovation Summit',
    description: 'Explore technology, innovation, and the future of digital solutions.',
    city: 'Lagos',
    venue: 'Eko Convention Centre',
    startsAt: '2026-12-15T10:00:00',
    published: true,
    tiers: [
      {
        id: 'tier-001',
        name: 'Regular',
        priceCents: 250000,
        capacity: 100,
        sold: 60
      },
      {
        id: 'tier-002',
        name: 'VIP',
        priceCents: 500000,
        capacity: 50,
        sold: 50
      }
    ]
  },
  {
    id: 'event-002',
    title: 'Creative Arts Exhibition',
    description: 'Discover artwork and creative expressions from talented artists.',
    city: 'Abuja',
    venue: 'Arts and Culture Centre',
    startsAt: '2026-12-20T12:00:00',
    published: true,
    tiers: [
      {
        id: 'tier-003',
        name: 'Standard',
        priceCents: 150000,
        capacity: 80,
        sold: 25
      },
      {
        id: 'tier-004',
        name: 'Premium',
        priceCents: 300000,
        capacity: 30,
        sold: 10
      }
    ]
  },
  {
    id: 'event-003',
    title: 'Business Growth Conference',
    description: 'Learn practical strategies for building and growing a business.',
    city: 'Port Harcourt',
    venue: 'Landmark Event Centre',
    startsAt: '2027-01-10T09:00:00',
    published: true,
    tiers: [
      {
        id: 'tier-005',
        name: 'General Admission',
        priceCents: 200000,
        capacity: 100,
        sold: 40
      },
      {
        id: 'tier-006',
        name: 'Executive',
        priceCents: 600000,
        capacity: 20,
        sold: 5
      }
    ]
  }
];
