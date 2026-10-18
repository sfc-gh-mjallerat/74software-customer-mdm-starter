import { Chip, alpha } from '@mui/material';
import { STAGE_COLORS } from '../types/models';

export default function StageChip({ stage }: { stage: string }) {
  const color = STAGE_COLORS[stage] ?? '#9E9E9E';
  return (
    <Chip
      label={stage.replace('_', ' ')}
      size="small"
      sx={{
        bgcolor: alpha(color, 0.15),
        color,
        fontWeight: 600,
        fontSize: '0.7rem',
        borderRadius: 1.5,
      }}
    />
  );
}
