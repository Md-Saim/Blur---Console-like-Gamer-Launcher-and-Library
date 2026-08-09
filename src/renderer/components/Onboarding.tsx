import React, { useState } from 'react';
import './Onboarding.css';

interface OnboardingProps {
  onComplete: (steamGridDbKey: string) => void;
}

export default function Onboarding({ onComplete }: OnboardingProps) {
  const [step, setStep] = useState<number>(1);
  const [apiKey, setApiKey] = useState('');

  const handleNext = () => {
    if (step === 1) {
      setStep(2);
    } else if (step === 2) {
      setStep(3);
      // Wait a moment for the user to see the 'Detecting' screen, then trigger complete
      setTimeout(() => {
        onComplete(apiKey);
      }, 3000);
    }
  };

  return (
    <div className="onboarding-container">
      {/* Background elements */}
      <div className="onboarding-bg" />
      <div className="onboarding-vignette" />
      
      {/* Ambient Bubbles */}
      <div className="glow-container">
        {[...Array(15)].map((_, i) => (
          <div key={i} className={`ambient-bubble bubble-${i + 1}`} />
        ))}
      </div>

      <div className="onboarding-content">
        {step === 1 && (
          <div className="onboarding-step fade-in">
            <h1 className="onboarding-logo">BLUR</h1>
            <h2>Welcome to Blur</h2>
            <p>Your premium console-grade PC game launcher.</p>
            <p className="onboarding-subtext">Sit back on the couch and experience your PC games like never before with dynamic themes, controller support, and instant access.</p>
            <button className="onboarding-btn" onClick={handleNext}>Next</button>
          </div>
        )}

        {step === 2 && (
          <div className="onboarding-step fade-in">
            <h2>Cover Art Configuration</h2>
            <p>Launcher uses the Pixabay API and SteamCDN to automatically download and place art covers and logos for your games.</p>
            
            <div className="api-key-section">
              <p className="api-key-label">Optional: You can use your own SteamGridDB API key to detect premium artwork for your accounts.</p>
              <a href="https://www.steamgriddb.com/profile/api" target="_blank" rel="noreferrer" className="api-link">Click here to learn how to get a SteamGridDB API key</a>
              
              <input 
                type="text" 
                className="api-input" 
                placeholder="Enter SteamGridDB API Key (Optional)" 
                value={apiKey}
                onChange={(e) => setApiKey(e.target.value)}
              />
            </div>

            <p className="onboarding-warning">When you click Next, the launcher will start detecting games from all platforms. Give it some time to finish and make sure you have a working internet connection.</p>

            <button className="onboarding-btn" onClick={handleNext}>Next</button>
          </div>
        )}

        {step === 3 && (
          <div className="onboarding-step fade-in">
            <h2 className="pulse-text">Detecting Games...</h2>
            <p>Please wait while Blur scans your system for installed games.</p>
          </div>
        )}
      </div>
    </div>
  );
}
