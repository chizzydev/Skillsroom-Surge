UPDATE chat_channels
SET title = 'Global Chat',
    description = 'The signed-in Skillsroom community chat.',
    updated_at = NOW()
WHERE slug = 'global_lobby';
