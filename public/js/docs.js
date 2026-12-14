
Scalar.createApiReference('#app', {
  url: '/openapi.json',
  // Pre-select the x-user-id header so "Test Request" works straight away.
  authentication: { preferredSecurityScheme: 'UserId' },
});
