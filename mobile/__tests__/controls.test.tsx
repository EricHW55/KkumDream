import React from 'react';
import {act,create,type ReactTestRenderer} from 'react-test-renderer';
import {RefreshControl,Text, Alert} from 'react-native';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {PullRefresh} from '../src/components/PullRefresh';
import {FavoriteButton} from '../src/components/Favorites';
import {useSessionStore} from '../src/store/sessionStore';
import { dreamFixture } from '../__fixtures__/dream';
import {useRoomChat} from '../src/data/useRoomChat';

test('Android nested scroll view survives repeated refresh gestures during a slow request', async()=>{
 let done!:()=>void;
 const reload=jest.fn(()=>new Promise<void>(resolve=>{done=resolve;}));
 let tree!:ReactTestRenderer;
 await act(async()=>{tree=create(<PullRefresh reload={reload}><Text>cards</Text></PullRefresh>);});
 const control=tree.root.findByType(RefreshControl);
 expect(control.props.children.props.children).toBe('cards');
 await act(async()=>{control.props.onRefresh();control.props.onRefresh();});
 expect(reload).toHaveBeenCalledTimes(1);
 expect(control.props.refreshing).toBe(true);
 await act(async()=>{done();});
 expect(control.props.refreshing).toBe(false);
 await act(async()=>{tree.unmount();});
});

test('archive and detail share a single write, failure retains the saved state',async()=>{
 const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:0},mutations:{gcTime:0}}});
 useSessionStore.setState({userId:'a',token:'test'});
 client.setQueryData(['dreams','favorites','a'],['d']);
 const network=jest.spyOn(globalThis,'fetch').mockImplementation(async(_url,init)=>{
   if(init?.method==='DELETE')throw new Error('offline');
   return new Response(JSON.stringify(['d']));
 });
 const alert=jest.spyOn(Alert,'alert').mockImplementation(()=>{});
 let tree!:ReactTestRenderer;
 try{
 const dream={...dreamFixture,id:'d',giverId:'a',status:'given' as const};
 await act(async()=>{tree=create(<QueryClientProvider client={client}><FavoriteButton dream={dream}/><FavoriteButton dream={dream} overlay/></QueryClientProvider>);});
 const buttons=tree.root.findAll(n=>n.props.accessibilityRole==='checkbox' && typeof n.props.onPress==='function');
 expect(buttons.length).toBeGreaterThanOrEqual(2);
 await act(async()=>{buttons[0].props.onPress();buttons[1].props.onPress();});
 expect(network.mock.calls.filter(([,init])=>init?.method==='DELETE')).toHaveLength(1);
 expect(alert).toHaveBeenCalled();
 expect(buttons.slice(0,2).map(b=>b.props.accessibilityState.checked)).toEqual([true,true]);
 }finally{
  await act(async()=>{tree?.unmount();});client.clear();
  network.mockRestore();alert.mockRestore();useSessionStore.setState({userId:null,token:null});
 }
});

test('offline sends keep their text and retry with the same id until the server confirms',async()=>{
 let chat!:ReturnType<typeof useRoomChat>;
 function Probe(){chat=useRoomChat('room','test');return null;}
 const watch=jest.spyOn(require('../src/data/chat'),'watchChat').mockReturnValue(()=>{});
 const network=jest.spyOn(globalThis,'fetch').mockRejectedValueOnce(new Error('offline'));
 let tree!:ReactTestRenderer;
 try{
  await act(async()=>{tree=create(<Probe/>);});
  await act(async()=>{await chat.send('별');});
  const item=chat.outbox[0];
  expect(item.error).toBeTruthy();
  const msg={id:'confirmed',clientId:item.clientId,seq:1,content:'별'};
  network.mockResolvedValueOnce(new Response(JSON.stringify(msg))).mockResolvedValueOnce(new Response(JSON.stringify([msg])));
  await act(async()=>{await chat.send(item.content,item.clientId);});
  expect(network.mock.calls[0][1]?.body).toEqual(network.mock.calls[1][1]?.body);
  expect(chat.outbox).toHaveLength(0);
  expect(chat.messages[0].content).toBe('별');
 }finally{await act(async()=>{tree?.unmount();});network.mockRestore();watch.mockRestore();}
});
