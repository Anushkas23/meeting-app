import { getInitials } from '../../utils/format.js';

interface ParticipantAvatarProps {
  name: string;
  size?: 'sm' | 'md' | 'lg';
}

const sizeClasses = {
  sm: 'h-12 w-12 text-base',
  md: 'h-20 w-20 text-2xl',
  lg: 'h-28 w-28 text-4xl',
};

export function ParticipantAvatar({ name, size = 'lg' }: ParticipantAvatarProps) {
  return (
    <div
      className={`flex items-center justify-center rounded-full bg-[#4F46E5]/20 border border-[#4F46E5]/40 font-semibold text-indigo-200 select-none ${sizeClasses[size]}`}
      aria-hidden="true"
    >
      {getInitials(name)}
    </div>
  );
}
