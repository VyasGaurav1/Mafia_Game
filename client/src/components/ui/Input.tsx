/**
 * Input Component
 * Styled input field with label support
 */

import { InputHTMLAttributes, forwardRef, useId } from 'react';

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label?: string;
  error?: string;
}

const Input = forwardRef<HTMLInputElement, InputProps>(({
  label,
  error,
  className = '',
  ...props
}, ref) => {
  const generated = useId();
  const id = props.id || generated;
  return (
    <div className="w-full">
      {label && (
        <label htmlFor={id} className="block text-sm font-medium text-gray-300 mb-2">
          {label}
        </label>
      )}
      <input
        id={id}
        ref={ref}
        className={`
          w-full px-4 py-3 
          bg-dark-700 border border-dark-500 rounded-lg
          text-white placeholder-gray-500 
          focus:outline-none focus:border-blood-500 focus:ring-1 focus:ring-blood-500
          transition-all duration-200
          ${error ? 'border-red-500' : ''}
          ${className}
        `}
        {...props}
      />
      {error && (
        <p className="mt-1 text-sm text-red-400">{error}</p>
      )}
    </div>
  );
});

Input.displayName = 'Input';

export default Input;
