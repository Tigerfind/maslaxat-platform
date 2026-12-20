import React from 'react';
import { Box, Typography, Button } from '@mui/material';
import Rule45 from './Rule45';

// Пусто: значок, короткая линия с выемкой 45° (как впадина между фигурами знака), текст и одно действие.
const EmptyState = ({ icon, title, subtitle, actionLabel, onAction }) => (
  <Box sx={{ textAlign: 'center', py: 8, px: 3 }}>
    {icon && (
      <Box sx={{ display: 'flex', justifyContent: 'center', color: 'var(--text3)', mb: 1.5 }}>
        {React.cloneElement(icon, { sx: { fontSize: 32 } })}
      </Box>
    )}
    <Rule45 style={{ width: 120, margin: '0 auto 20px', color: 'var(--accent-light)' }} />
    <Typography variant="h6" sx={{ color: 'var(--text)', mb: 1 }}>{title}</Typography>
    {subtitle && (
      <Typography variant="body2" sx={{ color: 'var(--text2)', mb: actionLabel ? 3 : 0, maxWidth: 400, mx: 'auto' }}>
        {subtitle}
      </Typography>
    )}
    {actionLabel && onAction && (
      <Button
        variant="contained"
        onClick={onAction}
        sx={{ background: 'var(--accent)', color: 'var(--on-accent)', px: 4, borderRadius: '8px', boxShadow: 'none', '&:hover': { background: 'var(--accent-dark)', boxShadow: 'none' } }}
      >
        {actionLabel}
      </Button>
    )}
  </Box>
);

export default EmptyState;
