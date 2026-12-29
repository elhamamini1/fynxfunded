import { describe, expect, it } from 'vitest';
import { emailActionRedirect } from '../lib/email-action-routing';
const query=(mode:string,continueUrl='')=>new URLSearchParams({mode,continueUrl,oobCode:'disposable-test-code',apiKey:'public-key',lang:'en'}).toString();
describe('shared auth email routing',()=>{
 for(const mode of ['resetPassword','verifyEmail','recoverEmail']) it('routes Finance '+mode+' to Finance',()=>{
  const url=new URL(emailActionRedirect(query(mode,'https://www.fynxfinanceworld.com/auth/login.html'))!);
  expect(url.origin).toBe('https://www.fynxfinanceworld.com');expect(url.pathname).toBe('/auth/action.html');expect(url.searchParams.get('mode')).toBe(mode);expect(url.searchParams.get('oobCode')).toBe('disposable-test-code');
 });
 it('keeps new and old Funded password resets on Funded',()=>{
  expect(emailActionRedirect(query('resetPassword'))).toBeNull();expect(emailActionRedirect(query('resetPassword','https://fynxfunded.com/reset-password'))).toBeNull();
 });
 it('uses the supported hosted handler for non-reset Funded actions',()=>{
  const url=new URL(emailActionRedirect(query('verifyEmail'))!);expect(url.origin).toBe('https://fynx-c7a28.firebaseapp.com');expect(url.searchParams.get('continueUrl')).toBe('https://fynxfunded.com/login');
 });
 it('never sends action codes to untrusted or lookalike origins',()=>{
  for(const origin of ['https://fynxfinanceworld.com.attacker.example','https://fynxfinanceworld.com@attacker.example','http://fynxfinanceworld.com','javascript:alert(1)'])expect(emailActionRedirect(query('resetPassword',origin))).toBeNull();
 });
 it('does not redirect incomplete links',()=>expect(emailActionRedirect('mode=resetPassword')).toBeNull());
});

describe('FYNXnews Trade verification callbacks', () => {
  const throughHandler = (url: string, mode = 'verifyEmail') => {
    const redirect = new URL(emailActionRedirect(query(mode, url))!);
    return new URL(redirect.searchParams.get('continueUrl')!);
  };
  it('retains the originating login host, market and portfolio, stripping unrelated state', () => {
    const next = '/trade/demo/?m=HL%3Axyz%3ANVDA&panel=portfolio&email=ignored&code=ignored';
    const url = throughHandler('https://www.fynxfunded.com/login?junk=ignored&next=' + encodeURIComponent(next));
    expect(url.origin + url.pathname).toBe('https://www.fynxfunded.com/login');
    expect(Array.from(url.searchParams.entries())).toEqual([['next', '/trade/demo?m=HL%3Axyz%3ANVDA&panel=portfolio']]);
  });
  it.each(['https://other.example/login', 'https://fynxfunded.com.evil.example/login', 'https://other.example@fynxfunded.com/login', 'https://fynxfunded.com/signup', 'http://www.fynxfunded.com/login'])('does not use a callback from %s', host => {
    expect(throughHandler(host + '?next=%2Ftrade%2Fdemo').href).toBe('https://fynxfunded.com/login');
  });
  it('leaves recovery flows alone and omits arbitrary nested destinations', () => {
    const login = 'https://www.fynxfunded.com/login?next=';
    for (const next of ['/trade/access', '/dashboard', '//other.example', '/trade/demo#code']) {
      expect(throughHandler(login + encodeURIComponent(next)).href).toBe('https://fynxfunded.com/login');
    }
    expect(throughHandler(login + '%2Ftrade%2Fdemo', 'recoverEmail').href).toBe('https://fynxfunded.com/login');
  });
});
