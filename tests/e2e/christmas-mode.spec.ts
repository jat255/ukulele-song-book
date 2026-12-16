import {test, expect} from '@playwright/test';

test('Christmas songs stay out of the library until Christmas mode is on, and selected songs are tagged in bulk', async ({page}) => {
  const songs=[
    {id:'1',song_id:'1',revision:'a',metadata_revision:0,source_only:false,title:'Blue Moon',artist:'Elvis',favorite:false,tags:['Jazz'],notes:''},
    {id:'2',song_id:'2',revision:'a',metadata_revision:0,source_only:false,title:'Silent Night',artist:'Traditional',favorite:false,tags:['Christmas'],notes:''},
    {id:'3',song_id:'3',revision:'a',metadata_revision:0,source_only:false,title:'Jingle Bells',artist:'Traditional',favorite:true,tags:[],notes:'Fast'},
    {id:'4',song_id:'4',revision:'a',metadata_revision:0,source_only:false,title:'Deck the Halls',artist:'Traditional',favorite:false,tags:[],notes:''},
  ];
  const patches:{id:string;body:Record<string,unknown>}[]=[];
  await page.route('**/api/library?*', route => route.fulfill({json:songs}));
  await page.route('**/api/arrangements/*/metadata', route => {
    const id=new URL(route.request().url()).pathname.split('/')[3];
    const body=route.request().postDataJSON() as {revision:number;favorite:boolean;tags:string[];notes:string};
    patches.push({id,body});
    const song=songs.find(item=>item.id===id)!;
    Object.assign(song,{tags:body.tags,metadata_revision:body.revision+1});
    return route.fulfill({json:{revision:body.revision+1,favorite:body.favorite,tags:body.tags,notes:body.notes,deleted:false,last_played:null}});
  });
  await page.goto('/');
  const titles=page.locator('.library-table tbody th a');
  await expect(titles).toHaveText(['Blue Moon','Deck the Halls','Jingle Bells']);

  const table=page.getByRole('table',{name:'Song library'});
  const before=(await table.boundingBox())!.y;
  await page.getByLabel('Select Jingle Bells').check();
  expect((await table.boundingBox())!.y).toBe(before);
  await page.getByLabel('Select Deck the Halls').check();
  await expect(page.getByText('2 selected')).toBeVisible();
  await page.locator('#bulk-tag').fill('Christmas');
  await page.getByRole('button',{name:'Apply tag'}).click();
  await expect(page.getByRole('status')).toHaveText('Tagged 2 songs “Christmas”. They are now in Christmas songs.');
  await expect(titles).toHaveText(['Blue Moon']);
  expect(patches.find(item=>item.id==='3')?.body).toEqual({revision:0,favorite:true,tags:['Christmas'],notes:'Fast'});

  const toggle=page.getByRole('button',{name:'Christmas songs',exact:true});
  await expect(toggle).toHaveAttribute('aria-pressed','false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed','true');
  await expect(page.getByRole('heading',{name:'Christmas songs'})).toBeVisible();
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells','Silent Night']);

  await page.reload();
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells','Silent Night']);
  await page.getByLabel('Select Silent Night').check();
  await page.locator('#bulk-tag').fill('christmas');
  await page.getByRole('button',{name:'Remove tag'}).click();
  await expect(page.getByRole('status')).toHaveText('Removed “christmas” from 1 song. They are back in the library.');
  expect(patches.at(-1)?.body.tags).toEqual([]);
  await expect(titles).toHaveText(['Deck the Halls','Jingle Bells']);

  await page.getByRole('button',{name:'Christmas songs',exact:true}).click();
  await expect(titles).toHaveText(['Blue Moon','Silent Night']);
});

test('selecting all shown songs respects the search', async ({page}) => {
  await page.route('**/api/library?*', route => {
    const q=new URL(route.request().url()).searchParams.get('q') ?? '';
    const songs=[
      {id:'1',song_id:'1',revision:'a',metadata_revision:0,source_only:false,title:'Winter Wonderland',artist:'',favorite:false,tags:[],notes:''},
      {id:'2',song_id:'2',revision:'a',metadata_revision:0,source_only:false,title:'Yesterday',artist:'',favorite:false,tags:[],notes:''},
    ];
    return route.fulfill({json:songs.filter(song=>song.title.toLowerCase().includes(q.toLowerCase()))});
  });
  await page.goto('/');
  await page.getByLabel('Search').fill('winter');
  await expect(page.locator('.library-table tbody th a')).toHaveText(['Winter Wonderland']);
  await page.getByLabel('Select all shown songs').check();
  await expect(page.getByText('1 selected')).toBeVisible();
});

test('applying an ordinary tag keeps songs in the library and leaves other tags alone', async ({page}) => {
  const songs=[{id:'1',song_id:'1',revision:'a',metadata_revision:3,source_only:false,title:'Blue Moon',artist:'Elvis',favorite:false,tags:['Jazz'],notes:''}];
  let body:any;
  await page.route('**/api/library?*', route => route.fulfill({json:songs}));
  await page.route('**/api/arrangements/*/metadata', route => {body=route.request().postDataJSON();return route.fulfill({json:{...body,revision:body.revision+1}});});
  await page.goto('/');
  await page.getByLabel('Select Blue Moon').check();
  await page.locator('#bulk-tag').fill('1950s');
  await page.getByRole('button',{name:'Apply tag'}).click();
  await expect(page.getByRole('status')).toHaveText('Tagged 1 song “1950s”.');
  expect(body).toEqual({revision:3,favorite:false,tags:['Jazz','1950s'],notes:''});
  await expect(page.getByRole('row').filter({hasText:'Blue Moon'})).toContainText('Jazz, 1950s');
});
