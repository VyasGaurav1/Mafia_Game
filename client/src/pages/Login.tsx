/**
 * Login Page
 * Authentication UI for login, registration, and guest mode
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { EntryShell } from './EntryShell';
import { useAuthStore } from '@/store/authStore';
import { FaArrowRight, FaUser } from 'react-icons/fa';


// Google OAuth Client ID - Should be set in environment variables
const GOOGLE_CLIENT_ID = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

// Extend Window interface for Google Sign-In
declare global {
  interface Window {
    google?: {
      accounts: {
        id: {
          initialize: (config: any) => void;
          renderButton: (container: HTMLElement, options: any) => void;
          prompt: () => void;
        };
      };
    };
  }
}

type AuthMode = 'login' | 'register';

const Login: React.FC = () => {
  const navigate = useNavigate();
  const { login, register, googleLogin, playAsGuest, isAuthenticated, isLoading, error, clearError } = useAuthStore();
  
  const [mode, setMode] = useState<AuthMode>('login');
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleGoogleResponse = useCallback(async (response: { credential: string }) => {
    try {
      await googleLogin(response.credential);
      navigate('/');
    } catch {
      setLocalError('Google login failed. Please try again.');
    }
  }, [googleLogin, navigate]);

  // Initialize Google Sign-In
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID) return;

    // Load Google Identity Services script
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.defer = true;
    document.head.appendChild(script);

    script.onload = () => {
      if (window.google) {
        window.google.accounts.id.initialize({
          client_id: GOOGLE_CLIENT_ID,
          callback: handleGoogleResponse,
          auto_select: false,
        });

        // Render the Google Sign-In button
        const googleButtonContainer = document.getElementById('google-signin-button');
        if (googleButtonContainer) {
          window.google.accounts.id.renderButton(
            googleButtonContainer,
            {
              type: 'standard',
              size: 'large',
              text: 'signin',
              shape: 'rectangular',
              logo_alignment: 'left',
              width: '100%'
            }
          );
        }
      }
    };

    return () => {
      if (document.head.contains(script)) {
        document.head.removeChild(script);
      }
    };
  }, [handleGoogleResponse]);

  // Redirect if already authenticated
  useEffect(() => {
    if (isAuthenticated) {
      navigate('/');
    }
  }, [isAuthenticated, navigate]);

  // Clear errors when switching modes
  useEffect(() => {
    clearError();
    setLocalError(null);
  }, [mode, clearError]);

  const validateForm = (): boolean => {
    setLocalError(null);

    if (mode === 'register') {
      if (!username || username.length < 3) {
        setLocalError('Username must be at least 3 characters');
        return false;
      }
      if (!email || !email.includes('@')) {
        setLocalError('Please enter a valid email');
        return false;
      }
      if (!password || password.length < 6) {
        setLocalError('Password must be at least 6 characters');
        return false;
      }
      if (password !== confirmPassword) {
        setLocalError('Passwords do not match');
        return false;
      }
    } else if (mode === 'login') {
      if (!email) {
        setLocalError('Please enter your email or username');
        return false;
      }
      if (!password) {
        setLocalError('Please enter your password');
        return false;
      }
    }

    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    
    if (!validateForm()) return;

    try {
      if (mode === 'login') {
        await login(email.trim(), password);
      } else if (mode === 'register') {
        await register(username.trim(), email.trim(), password, displayName.trim() || undefined);
      }
      navigate('/');
    } catch {
      // Error is handled by store
    }
  };

  const handleGuestPlay = async () => {
    try {
      await playAsGuest();
      navigate('/');
    } catch {
      // Error is handled by store
    }
  };

  const currentError = localError || error;
  const registering = mode === 'register';
  return <EntryShell><section className="entry-focus">
    <div className="entry-focus-art" aria-hidden="true" />
    <div className="entry-focus-body">
      <p className="entry-kicker"><FaUser /> Player account</p>
      <h1>{registering ? 'Create an account.' : 'Sign in.'}</h1>
      <div className="entry-auth-tabs" aria-label="Account action">
        <button type="button" aria-pressed={!registering} onClick={() => setMode('login')}>Sign in</button>
        <button type="button" aria-pressed={registering} onClick={() => setMode('register')}>Register</button>
      </div>
      <form onSubmit={handleSubmit} className="entry-form">
        {registering && <>
          <label>Username<input className="entry-input" required minLength={3} maxLength={24} autoComplete="username"
            value={username} onChange={e => setUsername(e.target.value)} /></label>
          <label>Display name <small>(optional)</small><input className="entry-input" maxLength={24} autoComplete="nickname"
            value={displayName} onChange={e => setDisplayName(e.target.value)} /></label>
        </>}
        <label>{registering ? 'Email' : 'Email or username'}<input className="entry-input" required
          type={registering ? 'email' : 'text'} autoComplete={registering ? 'email' : 'username'}
          value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label>Password<input className="entry-input" required type="password" minLength={registering ? 6 : undefined}
          autoComplete={registering ? 'new-password' : 'current-password'} value={password} onChange={e => setPassword(e.target.value)} /></label>
        {registering && <label>Confirm password<input className="entry-input" required type="password" autoComplete="new-password"
          value={confirmPassword} onChange={e => setConfirmPassword(e.target.value)} /></label>}
        {currentError && <p role="alert" className="entry-error">{currentError}</p>}
        <button className="entry-btn entry-primary" disabled={isLoading}>
          {isLoading ? 'Please wait…' : registering ? 'Create account' : 'Sign in'}<FaArrowRight />
        </button>
      </form>
      <div className="entry-stack">
        {GOOGLE_CLIENT_ID && <div id="google-signin-button" />}
        <button className="entry-btn entry-secondary" onClick={handleGuestPlay} disabled={isLoading}>Play as guest</button>
      </div>
      <Link className="entry-text-link" to="/">Back to home</Link>
    </div>
  </section></EntryShell>;
};

export default Login;
